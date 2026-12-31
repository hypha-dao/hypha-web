/**
 * What the ops script asks the chain about app operations (#3010): whether one the wallet sent is on
 * it, and whether one that was confirmed still is. Reads only. It looks the operation up by its hash
 * and decides nothing about whose it is: saving a Space needs the person's wallet, so that stays with
 * `confirmOperation` on the server.
 *
 * Server code only. No `server-only` import, because the ops script runs outside Next; nothing on the
 * client side imports it.
 */
import { createPublicClient, http, type PublicClient } from 'viem';
import { base } from 'viem/chains';
import { SPACE_FACTORY_CHAIN_ID } from './space-create';
import { isHash } from './signing';
import { SLUG_HOLD_MS, operationEndsAt } from './status';
import {
  findUserOperationTransaction,
  receiptOf,
  spacesCreatedBy,
  userOperationEventIn,
  type ChainClient,
} from './server/verify-space-create';

export { SLUG_HOLD_MS };

export type OpsChainClient = ChainClient & Pick<PublicClient, 'getChainId'>;

/** The public Base endpoint, used when no other is named. */
const DEFAULT_RPC_URL = 'https://mainnet.base.org';

export function createOpsChainClient(rpcUrl?: string): OpsChainClient {
  return createPublicClient({
    chain: base,
    // The public endpoint limits requests: wait 1, 2, 4, 8 and 16 seconds before giving up.
    transport: http(rpcUrl || DEFAULT_RPC_URL, {
      retryCount: 5,
      retryDelay: 1_000,
    }),
  }) as unknown as OpsChainClient;
}

/**
 * Whether the endpoint is the chain Spaces are created on; null when it does not answer. Asked before
 * anything else: another chain has the same EntryPoint, and would say that nothing was ever sent.
 */
export async function isSpaceChain(
  client: OpsChainClient,
): Promise<boolean | null> {
  try {
    return (await client.getChainId()) === SPACE_FACTORY_CHAIN_ID;
  } catch {
    return null;
  }
}

/** A day of blocks takes about nine searches; more than this means the chain got much faster. */
const MAX_SEARCHES = 20;

/**
 * - `on_chain`: it was included, whatever came of it (`readSentOperation` says what);
 * - `absent`: every block up to its end was searched and it is not there;
 * - `unfinished`: the search did not get to its end;
 * - `unavailable`: the chain could not be read.
 */
export type SentOperationSearch =
  | 'on_chain'
  | 'absent'
  | 'unfinished'
  | 'unavailable';

/**
 * Looks for an operation past its end, from where the last check stopped. `searchBlock` is where the
 * next one goes on from, whatever stopped this one; null before the first part was searched.
 */
export async function searchSentOperation(
  op: {
    userOpHash: string | null;
    approvedAt: Date;
    searchBlock: number | null;
  },
  client: ChainClient,
): Promise<{
  outcome: SentOperationSearch;
  searchBlock: number | null;
  txHash?: `0x${string}`;
}> {
  let searchBlock = op.searchBlock;
  const stop = (outcome: SentOperationSearch) => ({ outcome, searchBlock });
  if (!isHash(op.userOpHash)) return stop('unavailable');
  try {
    for (let i = 0; i < MAX_SEARCHES; i++) {
      const search = await findUserOperationTransaction(client, op.userOpHash, {
        approvedAt: op.approvedAt,
        searchBlock,
        endedAt: operationEndsAt(op.approvedAt),
      });
      if ('txHash' in search)
        return { ...stop('on_chain'), txHash: search.txHash };
      searchBlock = search.nextBlock;
      if (search.ended) return stop('absent');
      if (search.atHead) return stop('unfinished');
    }
    return stop('unfinished');
  } catch {
    return stop('unavailable');
  }
}

/** The Spaces a user operation created, by whoever sent it; null when it is not there or failed. */
function spacesOf(
  receipt: NonNullable<Awaited<ReturnType<typeof receiptOf>>>,
  userOpHash: `0x${string}`,
): number[] | null {
  const event = userOperationEventIn(receipt, userOpHash);
  if (receipt.status !== 'success' || !event?.args.success) return null;
  return [
    ...new Set(
      spacesCreatedBy(receipt, event.logIndex, event.args.sender).map((e) =>
        Number(e.args.spaceId),
      ),
    ),
  ];
}

/** What came of an operation that is on chain. `no_space`: it went through and made none, or several. */
export async function readSentOperation(
  op: { userOpHash: string | null; txHash: string | null },
  finalized: FinalizedBlock,
  client: ChainClient,
): Promise<
  | { kind: 'space'; web3SpaceId: number }
  | { kind: 'chain_failed' }
  | { kind: 'no_space' }
  | { kind: 'not_final' }
  | { kind: 'unavailable' }
> {
  if (!isHash(op.txHash) || !isHash(op.userOpHash))
    return { kind: 'unavailable' };
  try {
    const receipt = await receiptOf(client, op.txHash);
    if (!receipt || !userOperationEventIn(receipt, op.userOpHash))
      return { kind: 'unavailable' };
    if (receipt.blockNumber > finalized.number) return { kind: 'not_final' };
    const spaces = spacesOf(receipt, op.userOpHash);
    if (!spaces) return { kind: 'chain_failed' };
    return spaces.length === 1
      ? { kind: 'space', web3SpaceId: spaces[0]! }
      : { kind: 'no_space' };
  } catch {
    return { kind: 'unavailable' };
  }
}

export type FinalizedBlock = { number: bigint; at: Date };

/** The newest block that cannot be undone any more, and its time. */
export async function finalizedBlock(
  client: ChainClient,
): Promise<FinalizedBlock> {
  const { number, timestamp } = await client.getBlock({
    blockTag: 'finalized',
  });
  if (number === null) throw new Error('no finalized block');
  return { number, at: new Date(Number(timestamp) * 1000) };
}

/**
 * - `ok`: its transaction is in a final block and created this Space;
 * - `not_final`: the block is not final yet, ask again later;
 * - `missing`: the chain does not have the transaction;
 * - `different`: the transaction is there and did not create this Space;
 * - `unavailable`: the chain could not be read.
 */
export type ConfirmedRecheck =
  | 'ok'
  | 'not_final'
  | 'missing'
  | 'different'
  | 'unavailable';

/** Whether a confirmed operation is still what was saved, once its block is final. */
export async function recheckConfirmedOperation(
  op: {
    userOpHash: string | null;
    txHash: string | null;
    web3SpaceId: number | null;
  },
  finalized: FinalizedBlock,
  client: ChainClient,
): Promise<ConfirmedRecheck> {
  if (!isHash(op.txHash) || !isHash(op.userOpHash) || op.web3SpaceId === null)
    return 'different';
  let receipt: Awaited<ReturnType<typeof receiptOf>>;
  try {
    receipt = await receiptOf(client, op.txHash);
  } catch {
    return 'unavailable';
  }
  if (!receipt) return 'missing';
  if (receipt.blockNumber > finalized.number) return 'not_final';
  return spacesOf(receipt, op.userOpHash)?.includes(op.web3SpaceId)
    ? 'ok'
    : 'different';
}
