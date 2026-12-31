import {
  parseAbiItem,
  parseEventLogs,
  type Log,
  type PublicClient,
  type TransactionReceipt,
} from 'viem';
import { daoSpaceFactoryImplementationAbi } from '../../generated';
import {
  SPACE_FACTORY_ADDRESS,
  spaceCreateChainSettings,
  type SpaceCreateStoredInput,
} from '../space-create';

/**
 * The on-chain checks of a `space.create` operation (#3010), before anything is written. Only
 * open standards are read (ERC-4337's EntryPoint log, the receipt, the factory's own getters), so
 * the checks do not depend on the wallet provider or its bundler.
 *
 * A user operation hash or a transaction hash reported by the page is a lookup handle, never
 * proof: the transaction is used only if its receipt carries the operation's user operation, sent
 * by the person's wallet, and that user operation created exactly one Space, after the approval,
 * with the stored settings.
 */

/** The ERC-4337 EntryPoint contracts (v0.6 and v0.7), the same address on every chain. */
export const ENTRY_POINTS = [
  '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789',
  '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
] as const;

/** Emitted by the EntryPoint after each user operation; the same in v0.6 and v0.7. */
export const USER_OPERATION_EVENT = parseAbiItem(
  'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
);

/** Blocks searched per call (half an hour of them on Base): the next call goes on from there. */
const SEARCH_BLOCKS = 10_000n;
/** The same past the end, or for a caller that needs the answer now (`wide`): almost three hours. */
const WIDE_SEARCH_BLOCKS = 50_000n;
/** The newest blocks (a minute) are searched again next time: a node may be behind its head. */
const RESCAN_BLOCKS = 300n;
/** Blocks per log query, under common RPC range limits. */
const LOG_CHUNK = 2_000n;
/** How close the first block is looked up by its time. */
const START_PRECISION_BLOCKS = 300n;
/** Server and chain clocks differ a little: a block this much before the approval still counts. */
const CLOCK_SKEW_MS = 30_000;

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export type ChainClient = Pick<
  PublicClient,
  | 'getTransactionReceipt'
  | 'getBlock'
  | 'getBlockNumber'
  | 'getLogs'
  | 'readContract'
>;

export type SpaceCreateFailure =
  | 'chain_failed'
  | 'other_sender'
  | 'no_space'
  | 'several_spaces'
  | 'before_approval'
  | 'executor_mismatch'
  | 'not_creator'
  | 'settings_mismatch';

export type SpaceCreateCheck =
  | {
      kind: 'verified';
      txHash: `0x${string}`;
      web3SpaceId: number;
      executor: `0x${string}`;
    }
  /**
   * Not on chain yet (or not found yet): nothing decided, look again later. `ended`: every block up
   * to the operation's end was searched, so it did not land in time. `atHead`: every block up to
   * the newest one was searched, so it is not on chain now.
   */
  | { kind: 'pending'; nextBlock?: number; ended?: boolean; atHead?: boolean }
  /** The chain could not be read: nothing decided, look again later. */
  | { kind: 'unavailable' }
  | {
      kind: 'refused';
      reason: SpaceCreateFailure;
      txHash: `0x${string}`;
      web3SpaceId?: number;
    };

export type SpaceCreateCheckInput = {
  userOpHash: `0x${string}`;
  /** A transaction hash the page reported: used only if it carries the user operation. */
  reportedTxHash?: `0x${string}` | null;
  /** A transaction hash already proven to carry the user operation (stored). */
  knownTxHash?: `0x${string}` | null;
  /** The person's wallet; null when they have none now: then nothing found can be verified. */
  wallet: `0x${string}` | null;
  approvedAt: Date;
  /** Where the last search stopped; without it, the search starts at the approval. */
  searchBlock?: number | null;
  /** The operation's end, given once it is past: the search then says whether it got there. */
  endedAt?: Date | null;
  /** Search more blocks in this call. */
  wide?: boolean;
  input: SpaceCreateStoredInput;
};

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const isEntryPoint = (address: string) =>
  ENTRY_POINTS.some((entryPoint) => same(entryPoint, address));

class ChainUnavailable extends Error {}

async function read<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    console.warn('[app-operations] chain read failed', {
      name: (error as Error)?.name,
    });
    throw new ChainUnavailable();
  }
}

export async function receiptOf(
  client: ChainClient,
  hash: `0x${string}`,
): Promise<TransactionReceipt | null> {
  try {
    return await client.getTransactionReceipt({ hash });
  } catch (error) {
    // Not mined yet (or unknown): not a failure of the node.
    if ((error as Error)?.name === 'TransactionReceiptNotFoundError')
      return null;
    console.warn('[app-operations] receipt read failed', {
      name: (error as Error)?.name,
    });
    throw new ChainUnavailable();
  }
}

/** The EntryPoint's event for this user operation in the receipt, if it is there. */
export function userOperationEventIn(
  receipt: TransactionReceipt,
  userOpHash: `0x${string}`,
) {
  const events = parseEventLogs({
    abi: [USER_OPERATION_EVENT],
    logs: receipt.logs.filter((log) => isEntryPoint(log.address)),
    eventName: 'UserOperationEvent',
  });
  return events.find((event) => same(event.args.userOpHash, userOpHash));
}

/**
 * A block from just before `time`, found by block timestamps: the chain's block time has changed
 * before, so it is never assumed. A few reads for a recent time, about twenty for a day ago.
 */
async function blockBefore(
  client: ChainClient,
  latest: bigint,
  time: Date,
): Promise<bigint> {
  const seconds = BigInt(Math.floor(time.getTime() / 1000));
  // Strictly: several blocks share one second, and all of the first second counts.
  const isBefore = async (blockNumber: bigint) =>
    (await read(() => client.getBlock({ blockNumber }))).timestamp < seconds;
  if (await isBefore(latest)) return latest;
  let after = latest;
  let before = latest;
  for (let back = START_PRECISION_BLOCKS; ; back *= 4n) {
    before = latest - back;
    if (before <= 0n) {
      before = 0n;
      break;
    }
    if (await isBefore(before)) break;
    after = before;
  }
  while (after - before > START_PRECISION_BLOCKS) {
    const middle = (after + before) / 2n;
    if (await isBefore(middle)) before = middle;
    else after = middle;
  }
  return before;
}

/**
 * The transaction that included the user operation, found by the EntryPoint's log, which is
 * indexed by the hash. Each call searches a bounded range, from just before the approval (nothing
 * can be included earlier) or from where the last call stopped, and says where the next one
 * starts: so a hash reported late, or a user operation included late, is still found. With `endedAt`
 * it also says whether every block up to that time has been searched, and always (`atHead`) whether
 * every block there is has been.
 */
export async function findUserOperationTransaction(
  client: ChainClient,
  userOpHash: `0x${string}`,
  {
    approvedAt,
    searchBlock,
    endedAt,
    wide = false,
  }: {
    approvedAt: Date;
    searchBlock?: number | null;
    endedAt?: Date | null;
    wide?: boolean;
  },
): Promise<
  | { txHash: `0x${string}` }
  | { nextBlock: number; ended: boolean; atHead: boolean }
> {
  const latest = await read(() => client.getBlockNumber());
  const from =
    searchBlock !== null && searchBlock !== undefined
      ? BigInt(searchBlock)
      : await blockBefore(
          client,
          latest,
          new Date(approvedAt.getTime() - CLOCK_SKEW_MS),
        );
  const last =
    from + (wide || endedAt ? WIDE_SEARCH_BLOCKS : SEARCH_BLOCKS) - 1n;
  const until = last < latest ? last : latest;
  for (let start = from; start <= until; start += LOG_CHUNK) {
    const end = start + LOG_CHUNK - 1n < until ? start + LOG_CHUNK - 1n : until;
    const logs = await read(() =>
      client.getLogs({
        address: [...ENTRY_POINTS],
        event: USER_OPERATION_EVENT,
        args: { userOpHash },
        fromBlock: start,
        toBlock: end,
      }),
    );
    const found = logs.find((log) => log.transactionHash);
    if (found?.transactionHash) return { txHash: found.transactionHash };
  }
  const settled = latest - RESCAN_BLOCKS;
  const next = until + 1n < settled ? until + 1n : settled;
  const nextBlock = Number(next > from ? next : from);
  // A node behind the last search's own blocks has not seen the newest ones.
  const atHead = until === latest && from <= latest;
  if (!endedAt) return { nextBlock, ended: false, atHead };
  // By the time of the last settled block: nodes behind the newest one must not end anything.
  const searched = until < settled ? until : settled;
  const { timestamp } = await read(() =>
    client.getBlock({ blockNumber: searched > 0n ? searched : 0n }),
  );
  return {
    nextBlock,
    ended: Number(timestamp) * 1000 >= endedAt.getTime(),
    atHead,
  };
}

/**
 * The factory's `SpaceCreated` events of this user operation, by this wallet: the logs between
 * the previous user operation's event in the bundle and this one's (each user operation's
 * execution logs come just before its own `UserOperationEvent`).
 */
export function spacesCreatedBy(
  receipt: TransactionReceipt,
  userOpEventIndex: number,
  wallet: `0x${string}`,
) {
  const entryPointEvents = parseEventLogs({
    abi: [USER_OPERATION_EVENT],
    logs: receipt.logs.filter((log) => isEntryPoint(log.address)),
    eventName: 'UserOperationEvent',
  });
  const previous = entryPointEvents
    .map((event) => event.logIndex)
    .filter((index) => index < userOpEventIndex);
  const after = previous.length ? Math.max(...previous) : -1;
  const segment = receipt.logs.filter(
    (log: Log) =>
      log.logIndex !== null &&
      log.logIndex > after &&
      log.logIndex < userOpEventIndex &&
      same(log.address, SPACE_FACTORY_ADDRESS),
  );
  return parseEventLogs({
    abi: daoSpaceFactoryImplementationAbi,
    logs: segment,
    eventName: 'SpaceCreated',
  }).filter((event) => same(event.args.creator, wallet));
}

/**
 * Checks, in order: the transaction that carries the user operation (the reported one if it does,
 * else found by the EntryPoint log); it succeeded; the user operation was sent by the wallet and
 * succeeded; it created exactly one Space (an event emitted twice for the same id counts once);
 * the block is not before the approval; the factory names the event's executor and the wallet as
 * creator; the Space's settings are the stored ones. Reads nothing from any database.
 */
export async function verifySpaceCreate(
  check: SpaceCreateCheckInput,
  client: ChainClient,
): Promise<SpaceCreateCheck> {
  try {
    return await verify(check, client);
  } catch (error) {
    if (error instanceof ChainUnavailable) return { kind: 'unavailable' };
    throw error;
  }
}

async function verify(
  check: SpaceCreateCheckInput,
  client: ChainClient,
): Promise<SpaceCreateCheck> {
  const { userOpHash, wallet } = check;

  let receipt: TransactionReceipt | null = null;
  for (const candidate of [check.knownTxHash, check.reportedTxHash]) {
    if (!candidate) continue;
    const found = await receiptOf(client, candidate);
    if (found && userOperationEventIn(found, userOpHash)) {
      receipt = found;
      break;
    }
  }
  if (!receipt) {
    const search = await findUserOperationTransaction(
      client,
      userOpHash,
      check,
    );
    if ('nextBlock' in search)
      return {
        kind: 'pending',
        nextBlock: search.nextBlock,
        ...(search.ended ? { ended: true } : {}),
        ...(search.atHead ? { atHead: true } : {}),
      };
    receipt = await receiptOf(client, search.txHash);
    // It is on chain, and this node has no receipt yet: never the same as not being there.
    if (!receipt) return { kind: 'unavailable' };
  }
  const txHash = receipt.transactionHash;
  const refused = (
    reason: SpaceCreateFailure,
    web3SpaceId?: number,
  ): SpaceCreateCheck => ({ kind: 'refused', reason, txHash, web3SpaceId });

  if (receipt.status !== 'success') return refused('chain_failed');
  const event = userOperationEventIn(receipt, userOpHash);
  // The lookup found it by this hash, so it is there; checked all the same.
  if (!event || event.logIndex === null) return { kind: 'unavailable' };
  if (wallet && !same(event.args.sender, wallet))
    return refused('other_sender');
  if (!event.args.success) return refused('chain_failed');
  // It may have made a Space: undecided until there is a wallet to compare the sender with.
  if (!wallet) return { kind: 'unavailable' };

  const created = spacesCreatedBy(receipt, event.logIndex, wallet);
  const ids = [...new Set(created.map((e) => e.args.spaceId))];
  if (ids.length === 0) return refused('no_space');
  if (ids.length > 1) return refused('several_spaces');
  const spaceId = ids[0]!;
  const web3SpaceId = Number(spaceId);
  const executor = created[0]!.args.executor;

  const block = await read(() =>
    client.getBlock({ blockNumber: receipt!.blockNumber }),
  );
  if (
    Number(block.timestamp) * 1000 <
    check.approvedAt.getTime() - CLOCK_SKEW_MS
  )
    return refused('before_approval', web3SpaceId);

  // Every read is at the Space's own block: a node that does not have it yet errors (look again
  // later) instead of answering with empty values, and later changes of the settings do not count.
  const factory = {
    address: SPACE_FACTORY_ADDRESS,
    abi: daoSpaceFactoryImplementationAbi,
    blockNumber: receipt.blockNumber,
  } as const;
  const onChainExecutor = (await read(() =>
    client.readContract({
      ...factory,
      functionName: 'getSpaceExecutor',
      args: [spaceId],
    }),
  )) as string;
  // The zero address: this node has not seen the Space yet. Look again later.
  if (!onChainExecutor || same(onChainExecutor, ZERO_ADDRESS))
    return { kind: 'unavailable' };
  if (!same(onChainExecutor, executor))
    return refused('executor_mismatch', web3SpaceId);
  const isCreator = (await read(() =>
    client.readContract({
      ...factory,
      functionName: 'isSpaceCreator',
      args: [spaceId, wallet],
    }),
  )) as boolean;
  if (!isCreator) return refused('not_creator', web3SpaceId);

  const details = (await read(() =>
    client.readContract({
      ...factory,
      functionName: 'getSpaceDetails',
      args: [spaceId],
    }),
  )) as readonly [
    bigint,
    bigint,
    bigint,
    readonly string[],
    readonly string[],
    bigint,
    bigint,
    bigint,
    string,
    string,
  ];
  const access = (await read(() =>
    client.readContract({
      ...factory,
      functionName: 'spaceAccess',
      args: [spaceId],
    }),
  )) as bigint;
  const discoverability = (await read(() =>
    client.readContract({
      ...factory,
      functionName: 'spaceDiscoverability',
      args: [spaceId],
    }),
  )) as bigint;
  const [unity, quorum, votingPowerSource, , , exitMethod, joinMethod] =
    details;
  const want = spaceCreateChainSettings(check.input);
  const matches =
    unity === BigInt(want.unity) &&
    quorum === BigInt(want.quorum) &&
    votingPowerSource === BigInt(want.votingPowerSource) &&
    exitMethod === BigInt(want.exitMethod) &&
    joinMethod === BigInt(want.joinMethod) &&
    access === BigInt(want.access) &&
    discoverability === BigInt(want.discoverability);
  if (!matches) return refused('settings_mismatch', web3SpaceId);

  return { kind: 'verified', txHash, web3SpaceId, executor };
}
