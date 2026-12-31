import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { OpsChainClient } from '@hypha-platform/core/app-operations/ops';
import * as h from '../testing/harness';
import * as t from '../testing/ops';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import {
  addSource,
  createChannel,
  revokeChannel,
  listStuckOperations,
  purgeOperations,
  recheckOperations,
  reconcile,
  settleOperations,
  type OpsContext,
} from '../ops';
import { runCli } from '../ops/cli';

/** #3010 on a real database: the commands for app operations that did not finish by themselves. */
const run = h.TEST_DB_URL ? describe : describe.skip;
const SECRET = 'ops-operations-test-secret-'.padEnd(48, 'x');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms);
const hash = (n: number) => `0x${n.toString(16).padStart(64, '0')}`;
const HYPHA = { channelSlug: 'hypha' };

/** A chain that has the given user operations, and blocks up to now. */
const chainWith = (...found: string[]) =>
  ({
    getChainId: async () => 8453,
    getBlockNumber: async () => 1_000_000n,
    getBlock: async ({ blockNumber }: { blockNumber?: bigint }) => ({
      number: 1_000_000n,
      timestamp: BigInt(
        Math.floor(Date.now() / 1000) -
          Number(1_000_000n - (blockNumber ?? 1_000_000n)) * 60,
      ),
    }),
    getLogs: async ({ args }: { args: { userOpHash: string } }) =>
      found.includes(args.userOpHash) ? [{ transactionHash: hash(999) }] : [],
    getTransactionReceipt: async () => {
      throw Object.assign(new Error('none'), {
        name: 'TransactionReceiptNotFoundError',
      });
    },
  } as unknown as OpsChainClient);
const brokenChain = {
  getChainId: async () => 8453,
  getBlockNumber: async () => {
    throw new Error('rpc down');
  },
  getBlock: async () => {
    throw new Error('rpc down');
  },
} as unknown as OpsChainClient;

const word = (hex: string) => hex.slice(2).padStart(64, '0');
/** The EntryPoint's `UserOperationEvent`, with nothing else in the transaction. */
const userOperationLog = (userOp: string, success: boolean) => ({
  address: '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
  topics: [
    '0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f',
    userOp,
    hash(11),
    hash(12),
  ],
  data: `0x${[hash(1), hash(success ? 1 : 0), hash(1), hash(1)]
    .map(word)
    .join('')}`,
  logIndex: 0,
  blockNumber: 5n,
  transactionHash: hash(999),
});

/** A chain where the given user operation created this Space, for the sender of the log above. */
const chainWithSpace = (userOp: string, web3SpaceId: number) =>
  ({
    ...chainWith(userOp),
    getTransactionReceipt: async () => ({
      status: 'success',
      blockNumber: 5n,
      transactionHash: hash(999),
      logs: [
        {
          address: '0xc8B8454D2F9192FeCAbc2C6F5d88F6434A2a9cd9',
          topics: [
            '0xa9db1ea69adf578e0e44cedd0833e20ea6b653f3c25b4518ed2874d5cad4bf15',
            hash(web3SpaceId),
            hash(11),
          ],
          data: `0x${[80, 50, 2, 1, 2, 13].map((n) => word(hash(n))).join('')}`,
          logIndex: 0,
          blockNumber: 5n,
          transactionHash: hash(999),
        },
        { ...userOperationLog(userOp, true), logIndex: 1 },
      ],
    }),
  } as unknown as OpsChainClient);

run('app operation commands', () => {
  let s: h.Harness;
  let ctx: OpsContext;
  let person: number;

  const operation = (
    id: string,
    over: {
      status?: string;
      approved?: Date | null;
      updated?: Date;
      error?: string | null;
      web3SpaceId?: number;
      userOp?: string | null;
      tx?: string | null;
    } = {},
  ) => {
    const updated = over.updated ?? ago(2 * DAY);
    return s.pool.query(
      `insert into app_operations
         (id, client_id, person_id, type, input, idempotency_key, request_hash, status, expires_at,
          approved_at, user_op_hash, tx_hash, error_code, result, created_at, updated_at)
       values ($1, 'app', $2, 'space.create', jsonb_build_object('slug', $1 || '-slug'), $1, 'h', $3, $4,
          $5, $6, $7, $8, $9, $4, $4)`,
      [
        id,
        person,
        over.status ?? 'submitted',
        updated,
        over.approved === undefined ? ago(2 * DAY) : over.approved,
        over.userOp === undefined ? hash(1) : over.userOp,
        over.tx ?? null,
        over.error ?? null,
        over.web3SpaceId === undefined
          ? null
          : {
              spaceId: 1,
              spaceSlug: `${id}-slug`,
              web3SpaceId: over.web3SpaceId,
            },
      ],
    );
  };
  const slug = (
    id: string,
    over: {
      state?: string;
      web3SpaceId?: number;
      expires?: Date;
      channel?: string;
    } = {},
  ) => {
    const reserved = (over.state ?? 'reserved') === 'reserved';
    return s.pool.query(
      `insert into space_slugs (slug, channel_id, state, operation_id, web3_space_id, expires_at)
       values ($1 || '-slug', $2, $3, $1, $4, $5)`,
      [
        id,
        over.channel ?? HYPHA_CHANNEL_ID,
        reserved ? 'reserved' : 'owned',
        over.web3SpaceId ?? null,
        reserved ? over.expires ?? ago(DAY) : null,
      ],
    );
  };
  const claim = (id: string, web3SpaceId: number, channel?: string) =>
    slug(id, { state: 'owned', web3SpaceId, channel });
  const op = async (id: string) =>
    (await s.pool.query('select * from app_operations where id = $1', [id]))
      .rows[0];
  const ids = async () =>
    (await s.pool.query('select id from app_operations order by id')).rows.map(
      (r) => r.id,
    );
  const slugs = async () =>
    (
      await s.pool.query(
        `select operation_id from space_slugs where operation_id is not null order by 1`,
      )
    ).rows.map((r) => r.operation_id);
  const clean = async () => {
    await s.pool.query('delete from app_operations');
    await s.pool.query(`delete from spaces where slug like 'op_%-slug'`);
    await s.pool.query(
      'delete from space_slugs where operation_id is not null',
    );
  };
  const outcomes = (r: {
    operations: { operationId: string; outcome: string }[];
  }) => Object.fromEntries(r.operations.map((o) => [o.operationId, o.outcome]));

  beforeAll(async () => {
    s = await h.makeServer({
      AUTH_SERVER_SECRET: SECRET,
      AUTH_SERVER_RESOURCES: `${t.API},${t.MCP}`,
    });
    await h.seedPeople(s.pool, [h.PERSON]);
    person = (
      await s.pool.query('select id from people where sub = $1', [h.PERSON])
    ).rows[0].id;
  });
  beforeEach(async () => {
    await clean();
    await t.resetOps(s);
    ctx = t.opsContext(s);
  });
  afterAll(async () => {
    await clean().catch(() => undefined);
    await t.resetOps(s).catch(() => undefined);
    await s.pool.end();
  });

  /** One of each kind that needs a person, and one of each that does not. */
  const seedAll = async () => {
    await operation('op_a_lost');
    await slug('op_a_lost');
    await operation('op_b_unsaved', { error: 'write_failed', userOp: hash(2) });
    await claim('op_b_unsaved', 71);
    await operation('op_c_kept', {
      status: 'failed',
      error: 'write_failed',
      web3SpaceId: 72,
    });
    await claim('op_c_kept', 72);
    await claim('op_d_gone', 73);
    // Fine as they are: still in its 24 hours, failed and free, waiting, and saved.
    await operation('op_e_recent', { approved: ago(24.5 * HOUR) });
    await claim('op_e_recent', 74);
    await operation('op_f_failed', { status: 'failed', error: 'timed_out' });
    await operation('op_g_pending', { status: 'pending', approved: null });
    await operation('op_h_saved', { status: 'confirmed', web3SpaceId: 75 });
    await claim('op_h_saved', 75);
  };

  it('list shows what did not finish by itself, and nothing about a person or a hash', async () => {
    expect(await listStuckOperations(ctx, HYPHA)).toEqual({
      channel: 'hypha',
      operations: [],
    });
    await seedAll();
    const r = await listStuckOperations(ctx, HYPHA);
    expect(
      Object.fromEntries(r.operations.map((o) => [o.operationId, o.reason])),
    ).toEqual({
      op_a_lost: 'not_checked',
      op_b_unsaved: 'not_saved',
      op_c_kept: 'slug_kept',
      op_d_gone: 'unknown_operation',
    });
    expect(r.operations.find((o) => o.operationId === 'op_b_unsaved')).toEqual({
      operationId: 'op_b_unsaved',
      slug: 'op_b_unsaved-slug',
      reason: 'not_saved',
      since: expect.any(String),
      web3SpaceId: 71,
    });
    expect(JSON.stringify(r)).not.toMatch(/0x|did:/);
    await expect(
      listStuckOperations(ctx, { channelSlug: 'nowhere' }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('settle ends what is not on chain, frees a kept slug, and leaves the rest', async () => {
    await seedAll();
    const mark = await t.auditMark(s.pool);
    expect(outcomes(await settleOperations(ctx, HYPHA, chainWith()))).toEqual({
      op_a_lost: 'ended',
      op_b_unsaved: 'on_chain',
      op_c_kept: 'slug_freed',
      op_d_gone: 'left',
    });
    expect(await op('op_a_lost')).toMatchObject({
      status: 'failed',
      error_code: 'timed_out',
      result: null,
      checked_at: expect.any(Date),
    });
    expect(await op('op_b_unsaved')).toMatchObject({ status: 'submitted' });
    expect(await op('op_e_recent')).toMatchObject({ status: 'submitted' });
    expect(await slugs()).toEqual([
      'op_b_unsaved',
      'op_d_gone',
      'op_e_recent',
      'op_h_saved',
    ]);
    const audit = await t.auditSince(s.pool, mark);
    expect(
      audit.map((a) => [a.action, a.detail.operation, a.detail.outcome]),
    ).toEqual([
      ['operation.settle', 'op_a_lost', 'timed_out'],
      ['operation.settle', 'op_c_kept', 'slug_freed'],
    ]);
    expect(JSON.stringify(audit)).not.toMatch(/0x|did:/);
    // Again: nothing more happens, and no audit row says it did.
    const again = await t.auditMark(s.pool);
    await settleOperations(ctx, HYPHA, chainWith());
    expect(await t.auditSince(s.pool, again)).toEqual([]);
  });

  it('settle changes nothing for one on chain, or while the chain cannot be read', async () => {
    await operation('op_a_lost');
    for (const [chain, outcome] of [
      // Found, and its receipt is not there yet.
      [chainWith(hash(1)), 'unavailable'],
      [brokenChain, 'unavailable'],
    ] as const) {
      expect(outcomes(await settleOperations(ctx, HYPHA, chain))).toEqual({
        op_a_lost: outcome,
      });
      expect(await op('op_a_lost')).toMatchObject({ status: 'submitted' });
    }
  });

  it('settle keeps how far a search got when the chain stops answering', async () => {
    await operation('op_a_lost');
    // One read of blocks works out where to start, then one part of 25 requests is searched.
    let asked = 0;
    const chain = chainWith();
    const cut = {
      ...chain,
      getBlock: async ({
        blockNumber = 1_000_000n,
      }: {
        blockNumber?: bigint;
      }) => ({
        number: blockNumber,
        timestamp: BigInt(
          Math.floor(ago(2 * DAY).getTime() / 1000) -
            100 +
            Math.floor((Number(blockNumber) - 400_000) / 5),
        ),
      }),
      getLogs: async () => {
        if ((asked += 1) > 25) throw new Error('rpc down');
        return [];
      },
    } as unknown as OpsChainClient;
    expect(outcomes(await settleOperations(ctx, HYPHA, cut))).toEqual({
      op_a_lost: 'unavailable',
    });
    const { status, search_block } = await op('op_a_lost');
    expect(status).toBe('submitted');
    expect(Number(search_block)).toBeGreaterThan(449_000);
  });

  it('settle searches the hour before the last search again', async () => {
    await operation('op_a_lost');
    await s.pool.query('update app_operations set search_block = 900000');
    const from: bigint[] = [];
    const chain = {
      ...chainWith(),
      getLogs: async ({ fromBlock }: { fromBlock: bigint }) => {
        from.push(fromBlock);
        return [];
      },
    } as unknown as OpsChainClient;
    await settleOperations(ctx, HYPHA, chain);
    expect(from[0]).toBe(882_000n);
  });

  it('settle leaves one whose last blocks are not final yet', async () => {
    await operation('op_a_lost');
    await operation('op_b_late', { tx: hash(999), userOp: hash(2) });
    const finalAt = (at: Date, receiptBlock: bigint) =>
      ({
        ...chainWith(),
        getBlock: async () => ({
          number: 1_000n,
          timestamp: BigInt(Math.floor(at.getTime() / 1000)),
        }),
        getTransactionReceipt: async () => ({
          status: 'success',
          blockNumber: receiptBlock,
          transactionHash: hash(999),
          logs: [userOperationLog(hash(2), false)],
        }),
      } as unknown as OpsChainClient);
    // Finality stands still since before the end of both.
    expect(
      outcomes(await settleOperations(ctx, HYPHA, finalAt(ago(25 * HOUR), 5n))),
    ).toEqual({ op_a_lost: 'not_final', op_b_late: 'not_final' });
    // Past the end, and the transaction itself is in a newer block.
    const named = { ...HYPHA, operationId: 'op_b_late' };
    expect(
      outcomes(await settleOperations(ctx, named, finalAt(ago(0), 1_001n))),
    ).toEqual({ op_b_late: 'not_final' });
    expect(await op('op_a_lost')).toMatchObject({ search_block: null });
    expect(await op('op_b_late')).toMatchObject({ status: 'submitted' });
    expect(
      outcomes(await settleOperations(ctx, named, finalAt(ago(0), 5n))),
    ).toEqual({ op_b_late: 'ended' });
  });

  it('another chain is refused before anything is asked of it', async () => {
    await operation('op_a_lost');
    await operation('op_h_saved', {
      status: 'confirmed',
      web3SpaceId: 75,
      tx: hash(9),
    });
    const sepolia = {
      ...chainWith(),
      getChainId: async () => 84532,
    } as unknown as OpsChainClient;
    for (const command of [settleOperations, recheckOperations])
      await expect(command(ctx, HYPHA, sepolia)).rejects.toMatchObject({
        code: 'invalid',
      });
    expect(await op('op_a_lost')).toMatchObject({
      status: 'submitted',
      search_block: null,
    });
  });

  it('one that failed on chain ends as that, and one that made no Space only when named', async () => {
    const landed = (success: boolean) =>
      ({
        ...chainWith(hash(1)),
        getTransactionReceipt: async () => ({
          status: 'success',
          blockNumber: 5n,
          transactionHash: hash(999),
          logs: [userOperationLog(hash(1), success)],
        }),
      } as unknown as OpsChainClient);
    await operation('op_a_lost');
    expect(outcomes(await settleOperations(ctx, HYPHA, landed(true)))).toEqual({
      op_a_lost: 'on_chain',
    });
    await settleOperations(
      ctx,
      { ...HYPHA, operationId: 'op_a_lost', endUnsaved: true },
      landed(true),
    );
    expect(await op('op_a_lost')).toMatchObject({
      status: 'failed',
      error_code: 'verification_failed',
      tx_hash: hash(999),
    });
    await operation('op_b_failed');
    expect(outcomes(await settleOperations(ctx, HYPHA, landed(false)))).toEqual(
      {
        op_b_failed: 'ended',
      },
    );
    expect(await op('op_b_failed')).toMatchObject({
      error_code: 'chain_failed',
      tx_hash: hash(999),
    });
  });

  it('an unsaved one is given up only by naming it; the on-chain id is kept', async () => {
    await seedAll();
    await expect(
      settleOperations(ctx, { ...HYPHA, endUnsaved: true }, chainWith()),
    ).rejects.toMatchObject({ code: 'invalid' });
    await expect(
      settleOperations(
        ctx,
        { ...HYPHA, operationId: 'op_h_saved' },
        chainWith(),
      ),
    ).rejects.toMatchObject({ code: 'not_found' });
    // For good, so not on what was saved about it alone: the chain has to answer.
    const unsaved = { ...HYPHA, operationId: 'op_b_unsaved', endUnsaved: true };
    expect(outcomes(await settleOperations(ctx, unsaved, brokenChain))).toEqual(
      { op_b_unsaved: 'unavailable' },
    );
    expect(await op('op_b_unsaved')).toMatchObject({ status: 'submitted' });
    expect(
      outcomes(
        await settleOperations(ctx, unsaved, chainWithSpace(hash(2), 71)),
      ),
    ).toEqual({ op_b_unsaved: 'ended' });
    expect(await op('op_b_unsaved')).toMatchObject({
      status: 'failed',
      error_code: 'write_failed',
      result: { spaceId: null, spaceSlug: null, web3SpaceId: 71 },
    });
    expect(
      outcomes(
        await settleOperations(
          ctx,
          { ...HYPHA, operationId: 'op_d_gone' },
          chainWith(),
        ),
      ),
    ).toEqual({ op_d_gone: 'slug_freed' });
    expect(await slugs()).not.toContain('op_b_unsaved');
    expect(await slugs()).not.toContain('op_d_gone');
    // Only the named ones.
    expect(await op('op_a_lost')).toMatchObject({ status: 'submitted' });
  });

  it('a command that fails before its commit leaves nothing behind', async () => {
    await seedAll();
    // How far the chain was searched is kept: it is true whatever the command did.
    const lost = async () => ({ ...(await op('op_a_lost')), search_block: 0 });
    const before = [await lost(), await slugs(), await ids()];
    const mark = await t.auditMark(s.pool);
    const failing = {
      ...ctx,
      beforeCommit: () => {
        throw new Error('stop');
      },
    };
    await expect(settleOperations(failing, HYPHA, chainWith())).rejects.toThrow(
      'stop',
    );
    await expect(purgeOperations(failing, HYPHA)).rejects.toThrow('stop');
    expect([await lost(), await slugs(), await ids()]).toEqual(before);
    expect(await t.auditSince(s.pool, mark)).toEqual([]);
  });

  it("another channel's operations are read with its stored secret, and that is audited", async () => {
    const { id } = await createChannel(ctx, {
      slug: 'argonauts',
      displayName: 'Argonauts',
    });
    const channelSlug = 'argonauts';
    await expect(
      listStuckOperations(ctx, { channelSlug }),
    ).rejects.toMatchObject({
      code: 'not_found',
    });
    await addSource(ctx, { channelSlug, secret: h.TEST_DB_URL!, level: 'L1' });
    await operation('op_a_lost');
    await slug('op_a_lost', { channel: id });
    await operation('op_c_kept', { status: 'failed', web3SpaceId: 72 });
    await claim('op_c_kept', 72, id);
    const mark = await t.auditMark(s.pool);
    expect(
      outcomes(await settleOperations(ctx, { channelSlug }, chainWith())),
    ).toEqual({ op_a_lost: 'ended', op_c_kept: 'slug_freed' });
    expect(await op('op_a_lost')).toMatchObject({ error_code: 'timed_out' });
    expect(await slugs()).toEqual([]);
    // Its own database is changed only once the audit row is stored.
    await operation('op_old', { status: 'failed', updated: ago(100 * DAY) });
    await operation('op_z_lost');
    const failing = {
      ...ctx,
      beforeCommit: () => {
        throw new Error('stop');
      },
    };
    await expect(purgeOperations(failing, { channelSlug })).rejects.toThrow(
      'stop',
    );
    await expect(
      settleOperations(failing, { channelSlug }, chainWith()),
    ).rejects.toThrow('stop');
    expect(await op('op_old')).toBeDefined();
    expect(await op('op_z_lost')).toMatchObject({ status: 'submitted' });
    const audit = (await t.auditSince(s.pool, mark)).slice(0, 3);
    expect(audit.map((a) => [a.action, a.channel_id])).toEqual([
      ['secret.read', id],
      ['operation.settle', id],
      ['operation.settle', id],
    ]);
  });

  it("another channel's slug is freed only after its operation ended", async () => {
    const channelSlug = 'argonauts';
    const { id } = await createChannel(ctx, {
      slug: channelSlug,
      displayName: 'Argonauts',
    });
    await addSource(ctx, { channelSlug, secret: h.TEST_DB_URL!, level: 'L1' });
    await operation('op_b_unsaved', { error: 'write_failed' });
    await claim('op_b_unsaved', 71, id);
    const cutOff = {
      ...ctx,
      beforeCommit: async () => {
        if ((await op('op_b_unsaved')).status === 'failed')
          throw new Error('stop');
      },
    };
    const named = {
      channelSlug,
      operationId: 'op_b_unsaved',
      endUnsaved: true,
    };
    await expect(
      settleOperations(cutOff, named, chainWithSpace(hash(1), 71)),
    ).rejects.toThrow('stop');
    expect(await slugs()).toEqual(['op_b_unsaved']);
    expect(await listStuckOperations(ctx, { channelSlug })).toMatchObject({
      operations: [{ operationId: 'op_b_unsaved', reason: 'slug_kept' }],
    });
    expect(outcomes(await settleOperations(ctx, { channelSlug }))).toEqual({
      op_b_unsaved: 'slug_freed',
    });
    expect(await slugs()).toEqual([]);
  });

  it("another channel's database is opened only while active, and with --yes when it is remote", async () => {
    const channelSlug = 'argonauts';
    const { id } = await createChannel(ctx, {
      slug: channelSlug,
      displayName: 'Argonauts',
    });
    const local = { ...ctx, remoteAllowed: false };
    await addSource(ctx, { channelSlug, secret: h.TEST_DB_URL!, level: 'L1' });
    expect(await listStuckOperations(local, { channelSlug })).toMatchObject({
      operations: [],
    });
    await s.pool.query(
      `update channel_sources set status = 'suspended' where channel_id = $1`,
      [id],
    );
    await expect(purgeOperations(ctx, { channelSlug })).rejects.toMatchObject({
      message: expect.stringContaining('suspended'),
    });
    await s.pool.query('delete from channel_sources where channel_id = $1', [
      id,
    ]);
    await addSource(ctx, {
      channelSlug,
      secret: 'postgresql://u:p@db.example.test/app',
      level: 'L1',
    });
    for (const command of [listStuckOperations, purgeOperations])
      await expect(command(local, { channelSlug })).rejects.toMatchObject({
        message: expect.stringContaining('--yes'),
      });
  });

  it("a revoked channel's slugs can still be freed", async () => {
    const channelSlug = 'argonauts';
    const { id } = await createChannel(ctx, {
      slug: channelSlug,
      displayName: 'Argonauts',
    });
    await addSource(ctx, { channelSlug, secret: h.TEST_DB_URL!, level: 'L1' });
    await operation('op_c_kept', { status: 'failed', web3SpaceId: 72 });
    await claim('op_c_kept', 72, id);
    await revokeChannel(ctx, { slug: channelSlug });
    const { rows } = await s.pool.query(
      'select status from channel_sources where channel_id = $1',
      [id],
    );
    expect(rows).toEqual([{ status: 'suspended' }]);
    expect(outcomes(await settleOperations(ctx, { channelSlug }))).toEqual({
      op_c_kept: 'slug_freed',
    });
    expect(await slugs()).toEqual([]);
  });

  it('purge deletes old ended ones without a Space, and old run-out reservations', async () => {
    const old = { updated: ago(100 * DAY), approved: ago(100 * DAY) };
    for (const status of ['pending', 'signing', 'rejected', 'failed'])
      await operation(`op_old_${status}`, { ...old, status });
    await operation('op_keep_confirmed', {
      ...old,
      status: 'confirmed',
      web3SpaceId: 5,
    });
    await operation('op_keep_onchain', {
      ...old,
      status: 'failed',
      web3SpaceId: 6,
    });
    // Its on-chain id is only in its claim.
    await operation('op_keep_claimed', { ...old, status: 'failed' });
    await claim('op_keep_claimed', 7);
    await operation('op_keep_sent', old);
    await operation('op_keep_young', {
      status: 'failed',
      updated: ago(80 * DAY),
    });
    await slug('op_old_signing', { expires: ago(99 * DAY) });
    await slug('op_keep_young', { expires: ago(79 * DAY) });
    await claim('op_keep_confirmed', 5);
    const mark = await t.auditMark(s.pool);
    expect(await purgeOperations(ctx, HYPHA)).toEqual({
      channel: 'hypha',
      olderThanDays: 90,
      operations: 4,
      reservations: 1,
    });
    expect(await ids()).toEqual([
      'op_keep_claimed',
      'op_keep_confirmed',
      'op_keep_onchain',
      'op_keep_sent',
      'op_keep_young',
    ]);
    expect(await slugs()).toEqual([
      'op_keep_claimed',
      'op_keep_confirmed',
      'op_keep_young',
    ]);
    expect(await purgeOperations(ctx, HYPHA)).toMatchObject({ operations: 0 });
    expect(await t.auditSince(s.pool, mark)).toMatchObject([
      { action: 'operation.purge', detail: { operations: 4, reservations: 1 } },
    ]);
    await expect(
      purgeOperations(ctx, { ...HYPHA, olderThanDays: 1 }),
    ).rejects.toMatchObject({ code: 'invalid' });
  });

  it('recheck reports a saved Space whose transaction the chain does not have', async () => {
    expect(await recheckOperations(ctx, HYPHA, brokenChain)).toMatchObject({
      checked: 0,
    });
    await operation('op_h_saved', {
      status: 'confirmed',
      web3SpaceId: 75,
      tx: hash(9),
    });
    await operation('op_old', {
      status: 'confirmed',
      web3SpaceId: 76,
      userOp: hash(3),
      updated: ago(30 * DAY),
    });
    expect(await recheckOperations(ctx, HYPHA, chainWith())).toEqual({
      channel: 'hypha',
      days: 7,
      checked: 1,
      notFinal: 0,
      operations: [
        {
          operationId: 'op_h_saved',
          slug: 'op_h_saved-slug',
          web3SpaceId: 75,
          outcome: 'missing',
        },
      ],
    });
    // Its block is newer than the final one: nothing is wrong.
    const recent = {
      ...chainWith(),
      getTransactionReceipt: async () => ({ blockNumber: 1_000_001n }),
    } as unknown as OpsChainClient;
    expect(await recheckOperations(ctx, HYPHA, recent)).toMatchObject({
      notFinal: 1,
      operations: [],
    });
    await expect(
      recheckOperations(ctx, HYPHA, brokenChain),
    ).rejects.toMatchObject({ code: 'state' });
  });

  it('reconcile counts the same ones as list, as information', async () => {
    const count = async () =>
      (await reconcile(ctx)).findings.filter(
        (f) => f.code === 'operations_need_attention',
      );
    expect(await count()).toEqual([]);
    await seedAll();
    const { operations } = await listStuckOperations(ctx, HYPHA);
    expect(await count()).toMatchObject([
      {
        severity: 'info',
        subject: 'hypha',
        note: expect.stringContaining(`${operations.length} app operation`),
      },
    ]);
  });

  it('command line: exit codes, and --yes for what writes', async () => {
    const exec = async (args: string[], url = h.TEST_DB_URL) => {
      const out: string[] = [];
      const err: string[] = [];
      const code = await runCli(
        ['operation', ...args],
        { OPS_DATABASE_URL: url, OPS_ACTOR: 'cli-test' },
        {
          out: (l) => void out.push(l),
          err: (l) => void err.push(l),
          readStdin: async () => '',
        },
        { pool: s.pool },
      );
      return { code, out: out.join('\n'), err: err.join('\n') };
    };
    const remote = 'postgresql://u:p@db.example.test/app';
    const on = ['--channel', 'hypha'];
    expect((await exec(['list', ...on], remote)).code).toBe(0);
    for (const args of [
      ['settle', ...on],
      ['purge', ...on],
      ['list', '--channel', 'argonauts'],
    ]) {
      const refused = await exec(args, remote);
      expect([refused.code, refused.err]).toEqual([
        64,
        expect.stringContaining('--yes'),
      ]);
    }
    await seedAll();
    const listed = await exec(['list', ...on]);
    expect(listed.code).toBe(2);
    expect(listed.out).toContain('op_a_lost "op_a_lost-slug" not_checked');
    // Its operation is gone, so the chain is not asked.
    const given = await exec([
      'settle',
      ...on,
      '--operation',
      'op_d_gone',
      '--end-unsaved',
      '--yes',
    ]);
    expect([given.code, given.out]).toEqual([
      0,
      expect.stringContaining('its slug is free'),
    ]);
    expect((await exec(['settle', ...on, '--operation=', '--yes'])).code).toBe(
      1,
    );
    expect(
      (await exec(['purge', ...on, '--older-than-days', '0', '--yes'])).code,
    ).toBe(1);
    expect((await exec(['purge', ...on, '--yes'])).code).toBe(0);
    expect((await exec(['list'])).code).toBe(1);
  });
});
