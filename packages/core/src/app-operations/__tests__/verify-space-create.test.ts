import { describe, expect, it, vi } from 'vitest';
import {
  encodeAbiParameters,
  encodeEventTopics,
  getAbiItem,
  type Abi,
} from 'viem';
import { daoSpaceFactoryImplementationAbi } from '../../generated';
import {
  ENTRY_POINTS,
  USER_OPERATION_EVENT,
  verifySpaceCreate,
  type ChainClient,
} from '../server/verify-space-create';
import {
  isSpaceChain,
  readSentOperation,
  recheckConfirmedOperation,
  searchSentOperation,
} from '../ops-chain';
import {
  SPACE_FACTORY_ADDRESS,
  type SpaceCreateStoredInput,
} from '../space-create';

const WALLET = '0x1111111111111111111111111111111111111111' as const;
const OTHER = '0x2222222222222222222222222222222222222222' as const;
const EXECUTOR = '0x3333333333333333333333333333333333333333' as const;
const PAYMASTER = '0x4444444444444444444444444444444444444444' as const;
const hash = (n: number) =>
  `0x${n.toString(16).padStart(64, '0')}` as `0x${string}`;
const USER_OP = hash(0xa1);
const TX = hash(0xb1);
const APPROVED_AT = new Date('2026-12-16T10:00:00Z');
const AFTER = BigInt(Math.floor(APPROVED_AT.getTime() / 1000) + 10);

const INPUT: SpaceCreateStoredInput = {
  title: 'Tidepool',
  description: 'A place',
  slug: 'tidepool',
  sandbox: true,
  unity: 80,
  quorum: 50,
  votingPowerSource: 2,
  exitMethod: 1,
  joinMethod: 2,
  access: 2,
  discoverability: 3,
};

function encodeLog(
  abi: Abi,
  eventName: string,
  args: Record<string, unknown>,
  address: string,
  logIndex: number,
) {
  const item = getAbiItem({ abi, name: eventName }) as {
    inputs: { name: string; type: string; indexed?: boolean }[];
  };
  const topics = encodeEventTopics({ abi, eventName, args } as never);
  const nonIndexed = item.inputs.filter((i) => !i.indexed);
  return {
    address,
    topics,
    data: encodeAbiParameters(
      nonIndexed as never,
      nonIndexed.map((i) => args[i.name]) as never,
    ),
    logIndex,
    transactionHash: TX,
    blockNumber: 100n,
  };
}

const userOpLog = (
  logIndex: number,
  {
    opHash = USER_OP,
    sender = WALLET,
    success = true,
    entryPoint = ENTRY_POINTS[1],
  } = {},
) =>
  encodeLog(
    [USER_OPERATION_EVENT],
    'UserOperationEvent',
    {
      userOpHash: opHash,
      sender,
      paymaster: PAYMASTER,
      nonce: 1n,
      success,
      actualGasCost: 1n,
      actualGasUsed: 1n,
    },
    entryPoint,
    logIndex,
  );

const spaceLog = (
  logIndex: number,
  {
    spaceId = 7n,
    creator = WALLET,
    emitter = SPACE_FACTORY_ADDRESS,
  }: { spaceId?: bigint; creator?: string; emitter?: string } = {},
) =>
  encodeLog(
    daoSpaceFactoryImplementationAbi as Abi,
    'SpaceCreated',
    {
      spaceId,
      unity: 80n,
      quorum: 50n,
      votingPowerSource: 2n,
      exitMethod: 1n,
      joinMethod: 2n,
      creator,
      executor: EXECUTOR,
    },
    emitter,
    logIndex,
  );

type Chain = {
  receipts: Record<string, { status: string; logs: unknown[] }>;
  lookup?: `0x${string}` | null;
  blockTime?: bigint;
  executor?: string;
  isCreator?: boolean;
  details?: bigint[];
  access?: bigint;
  discoverability?: bigint;
  failReads?: boolean;
};

function client(chain: Chain) {
  const notFound = Object.assign(new Error('not found'), {
    name: 'TransactionReceiptNotFoundError',
  });
  return {
    getTransactionReceipt: vi.fn(async ({ hash }: { hash: string }) => {
      const r = chain.receipts[hash];
      if (!r) throw notFound;
      return {
        transactionHash: hash,
        blockNumber: 100n,
        status: r.status,
        logs: r.logs,
      };
    }),
    getBlock: vi.fn(async () => ({ timestamp: chain.blockTime ?? AFTER })),
    getBlockNumber: vi.fn(async () => 120n),
    getLogs: vi.fn(async () =>
      chain.lookup ? [{ transactionHash: chain.lookup }] : [],
    ),
    readContract: vi.fn(async ({ functionName }: { functionName: string }) => {
      if (chain.failReads) throw new Error('rpc down');
      switch (functionName) {
        case 'getSpaceExecutor':
          return chain.executor ?? EXECUTOR;
        case 'isSpaceCreator':
          return chain.isCreator ?? true;
        case 'getSpaceDetails': {
          const [u, q, v, e, j] = chain.details ?? [80n, 50n, 2n, 1n, 2n];
          return [u, q, v, [], [WALLET], e, j, AFTER, WALLET, EXECUTOR];
        }
        case 'spaceAccess':
          return chain.access ?? 2n;
        case 'spaceDiscoverability':
          return chain.discoverability ?? 3n;
      }
      throw new Error(`unexpected ${functionName}`);
    }),
  } as unknown as ChainClient & {
    getLogs: ReturnType<typeof vi.fn>;
  };
}

const good = () => ({ status: 'success', logs: [spaceLog(3), userOpLog(4)] });

const run = (chain: Chain, extra: { reportedTxHash?: `0x${string}` } = {}) =>
  verifySpaceCreate(
    {
      userOpHash: USER_OP,
      wallet: WALLET,
      approvedAt: APPROVED_AT,
      input: INPUT,
      ...extra,
    },
    client(chain),
  );

describe('verifySpaceCreate', () => {
  it('verifies the reported transaction when it carries the user operation', async () => {
    const r = await run({ receipts: { [TX]: good() } }, { reportedTxHash: TX });
    expect(r).toEqual({
      kind: 'verified',
      txHash: TX,
      web3SpaceId: 7,
      executor: EXECUTOR,
    });
  });

  it('finds the transaction by the EntryPoint log when nothing was reported', async () => {
    const r = await run({ receipts: { [TX]: good() }, lookup: TX });
    expect(r.kind).toBe('verified');
  });

  it('ignores a reported transaction that does not carry the user operation (forged)', async () => {
    const forged = hash(0xf0);
    const c = client({
      receipts: {
        [forged]: {
          status: 'success',
          logs: [spaceLog(0), userOpLog(1, { opHash: hash(0xee) })],
        },
        [TX]: good(),
      },
      lookup: TX,
    });
    const r = await verifySpaceCreate(
      {
        userOpHash: USER_OP,
        reportedTxHash: forged,
        wallet: WALLET,
        approvedAt: APPROVED_AT,
        input: INPUT,
      },
      c,
    );
    expect(r).toMatchObject({ kind: 'verified', txHash: TX });
    expect(c.getLogs).toHaveBeenCalled();
  });

  it('is pending while the user operation is on no transaction yet', async () => {
    expect(await run({ receipts: {}, lookup: null })).toMatchObject({
      kind: 'pending',
    });
  });

  it('decides nothing about one on chain while the person has no wallet', async () => {
    const r = await verifySpaceCreate(
      {
        userOpHash: USER_OP,
        reportedTxHash: TX,
        wallet: null,
        approvedAt: APPROVED_AT,
        input: INPUT,
      },
      client({ receipts: { [TX]: good() } }),
    );
    expect(r).toEqual({ kind: 'unavailable' });
  });

  it('refuses a user operation sent by another wallet', async () => {
    const r = await run({
      receipts: {
        [TX]: {
          status: 'success',
          logs: [
            spaceLog(0, { creator: OTHER }),
            userOpLog(1, { sender: OTHER }),
          ],
        },
      },
      lookup: TX,
    });
    expect(r).toMatchObject({ kind: 'refused', reason: 'other_sender' });
  });

  it('refuses a reverted transaction and a failed user operation as chain_failed', async () => {
    expect(
      await run({
        receipts: { [TX]: { status: 'reverted', logs: good().logs } },
        lookup: TX,
      }),
    ).toMatchObject({ kind: 'refused', reason: 'chain_failed' });
    expect(
      await run({
        receipts: {
          [TX]: { status: 'success', logs: [userOpLog(0, { success: false })] },
        },
        lookup: TX,
      }),
    ).toMatchObject({ kind: 'refused', reason: 'chain_failed' });
  });

  it('counts a SpaceCreated emitted twice for the same id once (#2547)', async () => {
    const r = await run({
      receipts: {
        [TX]: {
          status: 'success',
          logs: [spaceLog(2), spaceLog(3), userOpLog(4)],
        },
      },
      lookup: TX,
    });
    expect(r).toMatchObject({ kind: 'verified', web3SpaceId: 7 });
  });

  it('refuses two different Spaces in one user operation', async () => {
    const r = await run({
      receipts: {
        [TX]: {
          status: 'success',
          logs: [spaceLog(2), spaceLog(3, { spaceId: 8n }), userOpLog(4)],
        },
      },
      lookup: TX,
    });
    expect(r).toMatchObject({ kind: 'refused', reason: 'several_spaces' });
  });

  it("does not count another user operation's Space in the same bundle", async () => {
    const r = await run({
      receipts: {
        [TX]: {
          status: 'success',
          logs: [
            spaceLog(0, { spaceId: 9n, creator: OTHER }),
            userOpLog(1, { opHash: hash(0xcc), sender: OTHER }),
            userOpLog(2),
          ],
        },
      },
      lookup: TX,
    });
    expect(r).toMatchObject({ kind: 'refused', reason: 'no_space' });
  });

  it('ignores a SpaceCreated from another contract', async () => {
    const r = await run({
      receipts: {
        [TX]: {
          status: 'success',
          logs: [spaceLog(0, { emitter: OTHER }), userOpLog(1)],
        },
      },
      lookup: TX,
    });
    expect(r).toMatchObject({ kind: 'refused', reason: 'no_space' });
  });

  it('refuses a block before the approval', async () => {
    const r = await run({
      receipts: { [TX]: good() },
      lookup: TX,
      blockTime: BigInt(Math.floor(APPROVED_AT.getTime() / 1000) - 3600),
    });
    expect(r).toMatchObject({
      kind: 'refused',
      reason: 'before_approval',
      web3SpaceId: 7,
    });
  });

  it('refuses when the factory names another executor or creator', async () => {
    expect(
      await run({ receipts: { [TX]: good() }, lookup: TX, executor: OTHER }),
    ).toMatchObject({ kind: 'refused', reason: 'executor_mismatch' });
    expect(
      await run({ receipts: { [TX]: good() }, lookup: TX, isCreator: false }),
    ).toMatchObject({ kind: 'refused', reason: 'not_creator' });
  });

  it('refuses settings that are not the stored ones', async () => {
    expect(
      await run({ receipts: { [TX]: good() }, lookup: TX, access: 0n }),
    ).toMatchObject({ kind: 'refused', reason: 'settings_mismatch' });
    expect(
      await run({
        receipts: { [TX]: good() },
        lookup: TX,
        details: [80n, 50n, 2n, 1n, 0n],
      }),
    ).toMatchObject({ kind: 'refused', reason: 'settings_mismatch' });
  });

  it('is unavailable when the chain cannot be read, or the node has not seen the Space', async () => {
    expect(
      await run({ receipts: { [TX]: good() }, lookup: TX, failReads: true }),
    ).toEqual({ kind: 'unavailable' });
    expect(
      await run({
        receipts: { [TX]: good() },
        lookup: TX,
        executor: '0x0000000000000000000000000000000000000000',
      }),
    ).toEqual({ kind: 'unavailable' });
  });

  it("reads the factory at the Space's own block, so a node behind it errors instead of answering", async () => {
    const c = client({ receipts: { [TX]: good() }, lookup: TX });
    await verifySpaceCreate(
      {
        userOpHash: USER_OP,
        wallet: WALLET,
        approvedAt: APPROVED_AT,
        input: INPUT,
      },
      c,
    );
    const reads = (c.readContract as ReturnType<typeof vi.fn>).mock.calls;
    expect(reads).toHaveLength(5);
    for (const [call] of reads) expect(call.blockNumber).toBe(100n);
  });

  it('verifies a second Space in the same transaction as another one (a bundle)', async () => {
    const r = await run({
      receipts: {
        [TX]: {
          status: 'success',
          logs: [
            spaceLog(0, { spaceId: 9n, creator: OTHER }),
            userOpLog(1, { opHash: hash(0xcc), sender: OTHER }),
            spaceLog(2),
            userOpLog(3),
          ],
        },
      },
      lookup: TX,
    });
    expect(r).toMatchObject({ kind: 'verified', web3SpaceId: 7 });
  });

  describe('the search for the user operation', () => {
    const BEFORE = BigInt(APPROVED_AT.getTime() / 1000) - 30n;
    /** A chain whose head is `headAge` seconds after the approval, with the Space at `included`. */
    const chain = ({
      head,
      headAge,
      blockSeconds = 0.2,
      included,
    }: {
      head: bigint;
      headAge: number;
      blockSeconds?: number;
      included?: bigint;
    }) => {
      const c = client({ receipts: included ? { [TX]: good() } : {} });
      const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
      const timeOf = (n: bigint) =>
        BigInt(
          Math.floor(
            APPROVED_AT.getTime() / 1000 +
              headAge -
              Number(head - n) * blockSeconds,
          ),
        );
      mock(c.getBlockNumber).mockResolvedValue(head);
      mock(c.getBlock).mockImplementation(
        async ({ blockNumber }: { blockNumber: bigint }) => ({
          timestamp: timeOf(blockNumber),
        }),
      );
      const receipt = mock(c.getTransactionReceipt).getMockImplementation()!;
      mock(c.getTransactionReceipt).mockImplementation(async (a: unknown) => ({
        ...(await receipt(a)),
        blockNumber: included,
      }));
      mock(c.getLogs).mockImplementation(
        async ({
          fromBlock,
          toBlock,
        }: {
          fromBlock: bigint;
          toBlock: bigint;
        }) =>
          included && fromBlock <= included && included <= toBlock
            ? [{ transactionHash: TX }]
            : [],
      );
      return { c, timeOf };
    };
    const search = async (
      c: ChainClient,
      searchBlock?: number,
      endedAt?: Date,
    ) => {
      const r = await verifySpaceCreate(
        {
          userOpHash: USER_OP,
          wallet: WALLET,
          approvedAt: APPROVED_AT,
          searchBlock,
          endedAt,
          input: INPUT,
        },
        c,
      );
      const calls = (c.getLogs as ReturnType<typeof vi.fn>).mock.calls.map(
        ([call]) =>
          call as {
            address: string[];
            args: { userOpHash: string };
            fromBlock: bigint;
            toBlock: bigint;
          },
      );
      return { r, calls };
    };

    it.each([0.2, 2])(
      'starts just before the approval, whatever the block time (%s s)',
      async (blockSeconds) => {
        const { c, timeOf } = chain({
          head: 1_000_000n,
          headAge: 86_400,
          blockSeconds,
        });
        const { calls } = await search(c);
        expect(calls[0]!.address).toEqual([...ENTRY_POINTS]);
        expect(calls[0]!.args.userOpHash).toBe(USER_OP);
        const from = calls[0]!.fromBlock;
        expect(timeOf(from)).toBeLessThanOrEqual(BEFORE);
        expect(timeOf(from + 300n)).toBeGreaterThanOrEqual(BEFORE);
        expect(
          (c.getBlock as ReturnType<typeof vi.fn>).mock.calls.length,
        ).toBeLessThan(25);
      },
    );

    it('finds one included a second after the approval, read a minute later', async () => {
      const { c } = chain({
        head: 71_000_300n,
        headAge: 60,
        included: 71_000_005n,
      });
      expect((await search(c)).r).toMatchObject({
        kind: 'verified',
        web3SpaceId: 7,
      });
    });

    it('finds one in the very second the search starts from, shared with the head', async () => {
      // The server clock is 30 s ahead: the head has the cut-off's own second.
      const { c, timeOf } = chain({
        head: 71_000_004n,
        headAge: -29.2,
        included: 71_000_001n,
      });
      expect(timeOf(71_000_004n)).toBe(BEFORE);
      expect(timeOf(71_000_001n)).toBe(BEFORE);
      expect((await search(c)).r).toMatchObject({ kind: 'verified' });
    });

    it('rescans the newest minute next time', async () => {
      const { c } = chain({ head: 1_000_000n, headAge: 100 });
      const { r, calls } = await search(c);
      expect(calls.at(-1)!.toBlock).toBe(1_000_000n);
      expect(r).toEqual({ kind: 'pending', nextBlock: 999_700, atHead: true });
    });

    it('goes on a bounded range at a time, without a gap, until a late inclusion', async () => {
      const { c } = chain({
        head: 1_000_000n,
        headAge: 172_800,
        included: 325_000n,
      });
      const first = await search(c, 310_000);
      for (let i = 1; i < first.calls.length; i++)
        expect(first.calls[i]!.fromBlock).toBe(
          first.calls[i - 1]!.toBlock + 1n,
        );
      expect(first.calls[0]!.fromBlock).toBe(310_000n);
      expect(first.calls.at(-1)!.toBlock).toBe(319_999n);
      expect(first.r).toEqual({ kind: 'pending', nextBlock: 320_000 });
      const second = await search(c, 320_000);
      expect(second.r).toMatchObject({ kind: 'verified', web3SpaceId: 7 });
    });

    it('searches more in one call when asked, and says whether it got to the newest block', async () => {
      const wide = (c: ChainClient) =>
        verifySpaceCreate(
          {
            userOpHash: USER_OP,
            wallet: WALLET,
            approvedAt: APPROVED_AT,
            wide: true,
            input: INPUT,
          },
          c,
        );
      // An hour of 0.2 second blocks: more than one ordinary call, less than a wide one.
      const hour = { head: 1_000_000n, headAge: 3_600 };
      expect((await search(chain(hour).c)).r).not.toHaveProperty('atHead');
      expect(await wide(chain(hour).c)).toMatchObject({
        kind: 'pending',
        atHead: true,
      });
      expect(
        await wide(chain({ ...hour, included: 995_000n }).c),
      ).toMatchObject({ kind: 'verified', web3SpaceId: 7 });
      // Five hours: not even a wide one gets there.
      expect(
        await wide(chain({ head: 1_000_000n, headAge: 18_000 }).c),
      ).not.toHaveProperty('atHead');
    });

    it('found on chain without its receipt yet: undecided, not absent', async () => {
      const { c } = chain({
        head: 1_000_000n,
        headAge: 100,
        included: 999_900n,
      });
      (c.getTransactionReceipt as ReturnType<typeof vi.fn>).mockRejectedValue(
        Object.assign(new Error('x'), {
          name: 'TransactionReceiptNotFoundError',
        }),
      );
      expect((await search(c)).r).toEqual({ kind: 'unavailable' });
    });

    describe('once the operation is past its end', () => {
      const DAY = 86_400;
      const END = new Date(APPROVED_AT.getTime() + DAY * 1000);

      it('searches the whole day at once on 2 second blocks, and says it ended', async () => {
        const { c } = chain({
          head: 1_000_000n,
          headAge: DAY + 900,
          blockSeconds: 2,
        });
        const { r, calls } = await search(c, undefined, END);
        expect(calls.at(-1)!.toBlock).toBe(1_000_000n);
        expect(r).toEqual({
          kind: 'pending',
          nextBlock: 999_700,
          ended: true,
          atHead: true,
        });
      });

      it('has not ended while blocks of that day are left, and goes on from there', async () => {
        const { c } = chain({ head: 1_000_000n, headAge: DAY + 900 });
        let from: number | undefined;
        let rounds = 0;
        for (;;) {
          const { r } = await search(c, from, END);
          if (r.kind !== 'pending') throw new Error(r.kind);
          rounds += 1;
          if (r.ended) break;
          expect(r.nextBlock).toBeGreaterThan(from ?? 0);
          from = r.nextBlock;
        }
        // 432,000 blocks of 0.2 seconds, 50,000 at a time.
        expect(rounds).toBe(9);
      });

      it('does not end on a node whose newest settled block is before the end', async () => {
        const { c } = chain({
          head: 1_000_000n,
          headAge: DAY + 100,
          blockSeconds: 2,
        });
        const { r } = await search(c, undefined, END);
        expect(r).toEqual({
          kind: 'pending',
          nextBlock: 999_700,
          atHead: true,
        });
      });

      it('still finds one that landed that day', async () => {
        const { c } = chain({
          head: 1_000_000n,
          headAge: DAY * 3,
          blockSeconds: 2,
          included: 900_000n,
        });
        expect((await search(c, undefined, END)).r).toMatchObject({
          kind: 'verified',
        });
      });
    });

    it('never moves back, also when a node is behind', async () => {
      const { c } = chain({ head: 9_000n, headAge: 100 });
      const { r, calls } = await search(c, 10_000);
      expect(calls).toHaveLength(0);
      expect(r).toEqual({ kind: 'pending', nextBlock: 10_000 });
    });
  });
});

describe('what the ops script asks the chain', () => {
  const saved = { userOpHash: USER_OP, txHash: TX, web3SpaceId: 7 };
  const recheck = (chain: Chain, finalized = 100n, op = saved) =>
    recheckConfirmedOperation(
      op,
      { number: finalized, at: new Date() },
      client(chain),
    );

  it('a saved Space is ok once its transaction is in a final block', async () => {
    expect(await recheck({ receipts: { [TX]: good() } })).toBe('ok');
    expect(await recheck({ receipts: { [TX]: good() } }, 99n)).toBe(
      'not_final',
    );
    expect(await recheck({ receipts: {} })).toBe('missing');
  });

  it('a transaction that did not create that Space is different', async () => {
    for (const receipt of [
      { status: 'reverted', logs: [] },
      {
        status: 'success',
        logs: [spaceLog(3), userOpLog(4, { success: false })],
      },
      { status: 'success', logs: [spaceLog(3, { spaceId: 8n }), userOpLog(4)] },
      {
        status: 'success',
        logs: [spaceLog(3, { emitter: PAYMASTER }), userOpLog(4)],
      },
    ])
      expect(await recheck({ receipts: { [TX]: receipt } })).toBe('different');
    expect(
      await recheck({ receipts: { [TX]: good() } }, 100n, {
        ...saved,
        web3SpaceId: null as never,
      }),
    ).toBe('different');
  });

  it('says what came of a sent operation', async () => {
    const read = (receipts: Chain['receipts']) =>
      readSentOperation(
        saved,
        { number: 1_000_000_000n, at: new Date() },
        client({ receipts }),
      );
    expect(await read({ [TX]: good() })).toEqual({
      kind: 'space',
      web3SpaceId: 7,
    });
    expect(
      await read({
        [TX]: {
          status: 'success',
          logs: [spaceLog(3), userOpLog(4, { success: false })],
        },
      }),
    ).toEqual({ kind: 'chain_failed' });
    // Another person's Space of the same bundle is not this operation's.
    expect(
      await read({
        [TX]: {
          status: 'success',
          logs: [spaceLog(3, { creator: OTHER }), userOpLog(4)],
        },
      }),
    ).toEqual({ kind: 'no_space' });
    expect(await read({})).toEqual({ kind: 'unavailable' });
  });

  it('knows the right chain from another one, and from no answer', async () => {
    const on = (getChainId: () => Promise<number>) =>
      isSpaceChain({ getChainId } as never);
    expect(await on(async () => 8453)).toBe(true);
    expect(await on(async () => 84532)).toBe(false);
    expect(
      await on(async () => {
        throw new Error('rpc down');
      }),
    ).toBeNull();
  });

  it('a node that cannot answer is unavailable, not missing', async () => {
    const c = client({ receipts: {} });
    vi.mocked(c.getTransactionReceipt).mockRejectedValue(new Error('rpc down'));
    expect(
      await recheckConfirmedOperation(
        saved,
        { number: 100n, at: new Date() },
        c,
      ),
    ).toBe('unavailable');
  });

  /** A chain with a block every 0.2 seconds, `hours` after the approval, and the operation at `at`. */
  const search = (
    hours: number,
    at?: bigint,
    userOpHash: string = USER_OP,
    {
      from = null,
      downAfter = Infinity,
    }: { from?: number | null; downAfter?: number } = {},
  ) => {
    let asked = 0;
    const head = 10_000_000n;
    const start = head - BigInt(hours * 3_600 * 5);
    const c = {
      getBlockNumber: async () => head,
      getBlock: async ({ blockNumber }: { blockNumber: bigint }) => ({
        timestamp: BigInt(
          Math.floor(
            APPROVED_AT.getTime() / 1000 + Number(blockNumber - start) / 5,
          ),
        ),
      }),
      getLogs: vi.fn(
        async ({
          fromBlock,
          toBlock,
        }: {
          fromBlock: bigint;
          toBlock: bigint;
        }) => {
          if ((asked += 1) > downAfter) throw new Error('rpc down');
          return at !== undefined &&
            fromBlock <= start + at &&
            start + at <= toBlock
            ? [{ transactionHash: TX }]
            : [];
        },
      ),
    };
    return searchSentOperation(
      { userOpHash, approvedAt: APPROVED_AT, searchBlock: from },
      c as unknown as ChainClient,
    );
  };

  it('searches the whole day in one go, and says absent only then', async () => {
    expect(await search(30)).toMatchObject({ outcome: 'absent' });
    expect(await search(30, 431_000n)).toMatchObject({ outcome: 'on_chain' });
    expect(await search(20)).toMatchObject({ outcome: 'unfinished' });
    expect(await search(30, undefined, '0xnot-a-hash')).toEqual({
      outcome: 'unavailable',
      searchBlock: null,
    });
  });

  it('a node that stops answering keeps what was searched, and the next run goes on', async () => {
    const cut = await search(30, 431_000n, USER_OP, { downAfter: 60 });
    expect(cut.outcome).toBe('unavailable');
    // Two parts of 25 requests were done, from just before the approval.
    expect(cut.searchBlock).toBeGreaterThan(10_000_000 - 540_000 + 99_000);
    expect(
      await search(30, 431_000n, USER_OP, { from: cut.searchBlock }),
    ).toMatchObject({ outcome: 'on_chain' });
  });
});
