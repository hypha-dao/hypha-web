import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import {
  encodeAbiParameters,
  encodeEventTopics,
  getAbiItem,
  type Abi,
} from 'viem';
import { HYPHA_CHANNEL_ID } from '@hypha-platform/storage-postgres';
import { daoSpaceFactoryImplementationAbi } from '../../generated';
import { SPACE_FACTORY_ADDRESS } from '../../app-operations/space-create';
import {
  ENTRY_POINTS,
  USER_OPERATION_EVENT,
} from '../../app-operations/server/verify-space-create';

/**
 * Creating a Space from an app, whole, next to the Hypha app's own create (#2784): prepare,
 * approve, the wallet's hash, the confirm, on two real databases and the real Space-to-channel
 * index. Only the wallet and the chain are stood in for: the chain answers as Base would for the
 * user operation the test "signs", and the on-chain checks run for real against it.
 *
 * Runs only when both are set, never against a shared, preview or production database:
 * - CHANNEL_TEST_PLATFORM_DATABASE_URL: a throwaway database with every migration applied.
 * - CHANNEL_TEST_SOURCE_DATABASE_URL: another one, the second channel's data.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 120_000, hookTimeout: 300_000 });

const conn = vi.hoisted(() => ({
  channel: '',
  platform: null as unknown,
  source: null as unknown,
}));
vi.mock('../../data-access/connection', () => ({
  connectionFor: ({ channelId }: { channelId?: string }) =>
    channelId === conn.channel ? conn.source : conn.platform,
}));

const PLATFORM_URL = process.env.CHANNEL_TEST_PLATFORM_DATABASE_URL;
const SOURCE_URL = process.env.CHANNEL_TEST_SOURCE_DATABASE_URL;
const RUN = `${Date.now() % 1_000_000}`;
const CHANNEL = { id: randomUUID(), slug: `flow-${RUN}` };
const APP = `https://flow-app-${RUN}.example/cimd.json`;
const PERSON_ID = 8_300_000 + Number(RUN);
const SUB = `did:test:flow-${RUN}`;
const WEB3 = 930_000_000 + Number(RUN) * 10;
const WALLET = '0x1111111111111111111111111111111111111111' as const;
/** The chain's newest block. */
const HEAD = 1_000_000n;
const PAYMASTER = '0x4444444444444444444444444444444444444444' as const;
/** Each Space has its own executor contract, as on Base. */
const executorOf = (web3SpaceId: number) =>
  `0x${web3SpaceId.toString(16).padStart(40, '0')}` as `0x${string}`;

const hash = (seed: string) =>
  `0x${Buffer.from(`${seed}-${RUN}`)
    .toString('hex')
    .padEnd(64, '0')
    .slice(0, 64)}` as `0x${string}`;

function log(
  abi: Abi,
  eventName: string,
  args: Record<string, unknown>,
  address: string,
  logIndex: number,
) {
  const { inputs } = getAbiItem({ abi, name: eventName }) as unknown as {
    inputs: { name: string; type: string; indexed?: boolean }[];
  };
  const data = inputs.filter((i) => !i.indexed);
  return {
    address,
    topics: encodeEventTopics({ abi, eventName, args } as never),
    data: encodeAbiParameters(
      data as never,
      data.map((i) => args[i.name]) as never,
    ),
    logIndex,
  };
}

describe.skipIf(!PLATFORM_URL || !SOURCE_URL)(
  'creating a Space from an app and from Hypha (databases)',
  () => {
    let platform: Pool;
    let source: Pool;
    let feature: typeof import('../operation-approval');
    let prepareOperation: typeof import('../prepare-operation').prepareOperation;
    let createSpace: typeof import('../../space/server/mutations').createSpace;
    let takenBeyondHypha: typeof import('../../data-access/space-index').isSlugTakenBeyondHypha;

    /** What the wallet sent: user operation hash → the transaction it ended in. */
    const mined = new Map<string, { tx: `0x${string}`; web3SpaceId: number }>();
    const byTx = (tx: string) =>
      [...mined].find(([, sent]) => sent.tx === tx) ?? null;
    /** The transaction the search by user operation finds; the other tests report theirs. */
    let landed: string | null = null;
    const chain = {
      getTransactionReceipt: async ({ hash: tx }: { hash: string }) => {
        const found = byTx(tx);
        if (!found)
          throw Object.assign(new Error('not found'), {
            name: 'TransactionReceiptNotFoundError',
          });
        const [userOpHash, { web3SpaceId }] = found;
        return {
          transactionHash: tx,
          blockNumber: HEAD - 1n,
          status: 'success',
          logs: [
            log(
              daoSpaceFactoryImplementationAbi as Abi,
              'SpaceCreated',
              {
                spaceId: BigInt(web3SpaceId),
                unity: 80n,
                quorum: 50n,
                votingPowerSource: 2n,
                exitMethod: 1n,
                joinMethod: 2n,
                creator: WALLET,
                executor: executorOf(web3SpaceId),
              },
              SPACE_FACTORY_ADDRESS,
              3,
            ),
            log(
              [USER_OPERATION_EVENT],
              'UserOperationEvent',
              {
                userOpHash,
                sender: WALLET,
                paymaster: PAYMASTER,
                nonce: 1n,
                success: true,
                actualGasCost: 1n,
                actualGasUsed: 1n,
              },
              ENTRY_POINTS[1],
              4,
            ),
          ],
        };
      },
      // Two seconds a block, up to now; the reported transactions are in the newest ones.
      getBlock: async ({ blockNumber }: { blockNumber: bigint }) => ({
        timestamp:
          BigInt(Math.floor(Date.now() / 1000)) - (HEAD - blockNumber) * 2n,
      }),
      getBlockNumber: async () => HEAD,
      getLogs: async () => (landed ? [{ transactionHash: landed }] : []),
      readContract: async ({
        functionName,
        args,
      }: {
        functionName: string;
        args: readonly [bigint];
      }) =>
        ({
          getSpaceExecutor: executorOf(Number(args[0])),
          isSpaceCreator: true,
          getSpaceDetails: [80n, 50n, 2n, [], [WALLET], 1n, 2n, 0n, '', ''],
          spaceAccess: 2n,
          spaceDiscoverability: 3n,
        }[functionName]),
    };

    const deps = {
      apiEnabled: async () => true,
      findChannel: async () => CHANNEL,
      openChannel: async () => true,
      findClient: async () => ({
        displayName: 'Flow app',
        channelId: CHANNEL.id,
        status: 'active',
        allowedOrigins: [],
      }),
      channelAccess: async () => ({
        ok: true,
        channelId: CHANNEL.id,
        slug: CHANNEL.slug,
        ceiling: ['spaces:read', 'spaces:create'],
        publishVotesOnChain: true,
      }),
      personIdOf: async () => PERSON_ID,
      wallet: async () => ({
        ok: true,
        wallet: { address: WALLET, signer: 'privy-smart-wallet' },
      }),
      signerProof: async () => 'ok',
      chain,
    } as never as Parameters<typeof feature.approveOperation>[1];

    /** The app asks; its slug comes from the title, as in Argonauts. */
    const prepare = (title: string) =>
      prepareOperation(
        {
          type: 'space.create',
          input: { title, description: 'A test Space.', sandbox: true },
          idempotencyKey: randomUUID(),
        },
        {
          channelId: CHANNEL.id,
          actor: {
            kind: 'user',
            person: { id: PERSON_ID, sub: SUB },
            address: null,
            via: {
              clientId: APP,
              scopes: ['spaces:read', 'spaces:create'],
              spaceGrants: null,
            },
          } as never,
        },
        { rateLimiter: { take: async () => ({ ok: true as const }) } },
      );
    const prepared = async (title: string) => {
      const r = await prepare(title);
      if (!r.ok) throw new Error(`not prepared: ${JSON.stringify(r)}`);
      const { id } = r.data.row;
      return { channelSlug: CHANNEL.slug, operationId: id, sub: SUB };
    };
    type Where = Awaited<ReturnType<typeof prepared>>;
    const approve = (where: Where) =>
      feature.approveOperation({ ...where, signerProof: 'proof' }, deps);
    /** The wallet signs and sends: the Space exists on chain with this id. */
    const sign = async (where: Where, web3SpaceId: number) => {
      const userOpHash = hash(`u${web3SpaceId % 1000}`);
      const tx = hash(`t${web3SpaceId % 1000}`);
      mined.set(userOpHash, { tx, web3SpaceId });
      expect(
        await feature.reportUserOperation({ ...where, userOpHash }, deps),
      ).toMatchObject({ ok: true, status: 'submitted' });
      return tx;
    };
    const confirm = (where: Where, txHash: `0x${string}`) =>
      feature.reportTransaction({ ...where, txHash }, deps);

    /** The Hypha app's write, after the person signed there. */
    const createInHypha = (title: string, web3SpaceId: number) =>
      createSpace({ title, description: 'x', web3SpaceId } as never, {
        db: conn.platform as never,
      });
    const taken = (slug: string) => takenBeyondHypha(slug, { now: new Date() });

    const slugRow = async (slug: string) =>
      (
        await platform.query(
          `select channel_id, state, web3_space_id, operation_id from space_slugs where slug = $1`,
          [slug],
        )
      ).rows[0];
    const ownerOf = async (id: number) =>
      (
        await platform.query(
          `select channel_id from space_owners where web3_space_id = $1`,
          [id],
        )
      ).rows[0]?.channel_id;
    const spacesNamed = async (pool: Pool, slug: string) =>
      (
        await pool.query(`select web3_space_id from spaces where slug = $1`, [
          slug,
        ])
      ).rows;

    beforeAll(async () => {
      platform = new Pool({ connectionString: PLATFORM_URL, max: 4 });
      source = new Pool({ connectionString: SOURCE_URL, max: 4 });
      conn.channel = CHANNEL.id;
      conn.platform = drizzle(platform);
      conn.source = drizzle(source);
      await Promise.all([
        platform.query(
          `insert into channels (id, slug, display_name) values ($1, $2, $2)`,
          [CHANNEL.id, CHANNEL.slug],
        ),
        source.query(`insert into people (id, sub, slug) values ($1, $2, $3)`, [
          PERSON_ID,
          SUB,
          `flow-${RUN}`,
        ]),
      ]);
      feature = await import('../operation-approval');
      ({ prepareOperation } = await import('../prepare-operation'));
      ({ createSpace } = await import('../../space/server/mutations'));
      ({ isSlugTakenBeyondHypha: takenBeyondHypha } = await import(
        '../../data-access/space-index'
      ));
    });

    afterAll(async () => {
      // Owner entries outlive a deleted Space (it still exists on chain), so by id, once it is gone.
      const forgetOwners = (pool: Pool) =>
        pool.query(
          `delete from space_owners where web3_space_id between $1 and $2`,
          [WEB3, WEB3 + 9],
        );
      if (source) {
        await source.query(`delete from app_operations where client_id = $1`, [
          APP,
        ]);
        await source.query(
          `delete from events where reference_entity = 'space' and reference_id in
             (select id from spaces where slug like $1)`,
          [`flow-${RUN}-%`],
        );
        await source.query(`delete from spaces where slug like $1`, [
          `flow-${RUN}-%`,
        ]);
        await forgetOwners(source);
        await source.query(`delete from people where id = $1`, [PERSON_ID]);
        await source.end();
      }
      if (platform) {
        await platform.query(`delete from spaces where slug like $1`, [
          `flow-${RUN}-%`,
        ]);
        await platform.query(`delete from space_slugs where channel_id = $1`, [
          CHANNEL.id,
        ]);
        await forgetOwners(platform);
        await platform.query(`delete from channels where id = $1`, [
          CHANNEL.id,
        ]);
        await platform.end();
      }
    });

    it("an app's Space ends in its channel's database and index, and Hypha cannot take its name", async () => {
      const title = `Flow ${RUN} Argo`;
      const slug = `flow-${RUN}-argo`;
      const where = await prepared(title);
      // Asking holds nothing: only the person's approval does.
      expect(await slugRow(slug)).toBeUndefined();
      expect(await taken(slug)).toBe(false);

      expect(await approve(where)).toMatchObject({ ok: true });
      expect(await slugRow(slug)).toMatchObject({
        channel_id: CHANNEL.id,
        state: 'reserved',
        operation_id: where.operationId,
      });
      // From here the Hypha form shows it as taken, and Hypha's database refuses it.
      expect(await taken(slug)).toBe(true);
      await expect(createInHypha(title, WEB3 + 9)).rejects.toThrow();

      const tx = await sign(where, WEB3 + 1);
      expect(await confirm(where, tx)).toMatchObject({
        ok: true,
        view: {
          status: 'confirmed',
          result: { spaceSlug: slug, web3SpaceId: WEB3 + 1 },
        },
      });
      expect(await slugRow(slug)).toMatchObject({
        channel_id: CHANNEL.id,
        state: 'owned',
        web3_space_id: WEB3 + 1,
      });
      expect(await ownerOf(WEB3 + 1)).toBe(CHANNEL.id);
      expect(await spacesNamed(source, slug)).toEqual([
        { web3_space_id: WEB3 + 1 },
      ]);
      expect(await spacesNamed(platform, slug)).toEqual([]);

      expect(await taken(slug)).toBe(true);
      await expect(createInHypha(title, WEB3 + 9)).rejects.toThrow();
      expect(await ownerOf(WEB3 + 9)).toBeUndefined();
      expect(await prepare(title)).toMatchObject({
        ok: false,
        code: 'conflict',
        field: 'slug',
      });
    });

    it('a Space made in Hypha is indexed by its write, and an app cannot take its name', async () => {
      const title = `Flow ${RUN} Hypha`;
      const slug = `flow-${RUN}-hypha`;
      // The app asked first, and the person has the approval page open.
      const where = await prepared(title);

      expect(await createInHypha(title, WEB3 + 2)).toMatchObject({ slug });
      expect(await slugRow(slug)).toMatchObject({
        channel_id: HYPHA_CHANNEL_ID,
        state: 'owned',
        web3_space_id: WEB3 + 2,
      });
      expect(await ownerOf(WEB3 + 2)).toBe(HYPHA_CHANNEL_ID);
      // Hypha's own Spaces are not "beyond Hypha": the form finds them by their row.
      expect(await taken(slug)).toBe(false);

      // Refused before the wallet is asked, so nothing is made on chain.
      expect(await approve(where)).toEqual({ ok: false, code: 'slug_taken' });
      expect(await prepare(title)).toMatchObject({
        ok: false,
        code: 'conflict',
        field: 'slug',
      });
      expect(await spacesNamed(source, slug)).toEqual([]);
      expect(await slugRow(slug)).toMatchObject({
        channel_id: HYPHA_CHANNEL_ID,
      });
    });

    it("when the channel's database refuses the write, the name is kept and the next try finishes", async () => {
      const slug = `flow-${RUN}-retry`;
      const where = await prepared(`Flow ${RUN} Retry`);
      expect(await approve(where)).toMatchObject({ ok: true });
      const tx = await sign(where, WEB3 + 3);

      const real = conn.source as { transaction: unknown };
      const broken = vi.spyOn(console, 'error').mockReturnValue(undefined);
      conn.source = new Proxy(real, {
        get: (target, key) => {
          if (key === 'transaction')
            return async () => {
              throw new Error('database down');
            };
          const value = Reflect.get(target, key);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      try {
        expect(await confirm(where, tx)).toMatchObject({
          ok: true,
          view: { status: 'submitted' },
        });
      } finally {
        conn.source = real;
        broken.mockRestore();
      }
      expect(await spacesNamed(source, slug)).toEqual([]);
      expect(await slugRow(slug)).toMatchObject({
        channel_id: CHANNEL.id,
        web3_space_id: WEB3 + 3,
      });
      expect(await taken(slug)).toBe(true);

      expect(await confirm(where, tx)).toMatchObject({
        ok: true,
        view: { status: 'confirmed', result: { spaceSlug: slug } },
      });
      expect(await spacesNamed(source, slug)).toEqual([
        { web3_space_id: WEB3 + 3 },
      ]);
    });

    /** Moves an operation and its reservation into the past, as if it was approved `ago` before. */
    const age = async (where: Where, ago: string) => {
      await source.query(
        `update app_operations set approved_at = approved_at - $2::interval,
           expires_at = expires_at - $2::interval where id = $1`,
        [where.operationId, ago],
      );
      await platform.query(
        `update space_slugs set retry_from = retry_from - $2::interval,
           expires_at = expires_at - $2::interval where operation_id = $1 and state = 'reserved'`,
        [where.operationId, ago],
      );
    };
    const statusRow = async (where: Where) =>
      (
        await source.query(
          `select status, error_code, checked_at from app_operations where id = $1`,
          [where.operationId],
        )
      ).rows[0];

    it('one that never lands ends after 24 hours, and anyone can have its name', async () => {
      const title = `Flow ${RUN} Lost`;
      const slug = `flow-${RUN}-lost`;
      const where = await prepared(title);
      expect(await approve(where)).toMatchObject({ ok: true });
      expect(
        await feature.reportUserOperation(
          { ...where, userOpHash: hash('never-mined') },
          deps,
        ),
      ).toMatchObject({ ok: true, status: 'submitted' });

      expect(await feature.checkApproval(where, deps)).toMatchObject({
        view: { status: 'submitted' },
      });
      expect((await statusRow(where)).checked_at).not.toBeNull();
      expect(await taken(slug)).toBe(true);
      expect(await prepare(title)).toMatchObject({ code: 'conflict' });

      // An hour later the same person can ask for it again; others cannot have it yet.
      await age(where, '61 minutes');
      expect(await prepare(title)).toMatchObject({ ok: true });
      expect(await taken(slug)).toBe(true);

      // After 24 hours the name is free before any check, and reading saves nothing.
      await age(where, '24 hours');
      expect(await taken(slug)).toBe(false);
      expect(await feature.loadApproval(where, deps)).toMatchObject({
        view: { status: 'unknown', error: { code: 'not_checked' } },
      });
      expect((await statusRow(where)).status).toBe('submitted');

      expect(await feature.checkApproval(where, deps)).toMatchObject({
        view: { status: 'failed', error: { code: 'timed_out' } },
      });
      expect(await statusRow(where)).toMatchObject({
        status: 'failed',
        error_code: 'timed_out',
      });
      expect(await slugRow(slug)).toBeUndefined();
      await createInHypha(title, WEB3 + 4);
      expect(await slugRow(slug)).toMatchObject({
        channel_id: HYPHA_CHANNEL_ID,
      });
    });

    it('one that landed is saved by the first check, however late', async () => {
      const slug = `flow-${RUN}-late`;
      const where = await prepared(`Flow ${RUN} Late`);
      expect(await approve(where)).toMatchObject({ ok: true });
      const tx = await sign(where, WEB3 + 5);
      await age(where, '3 days');
      expect(await confirm(where, tx)).toMatchObject({
        view: { status: 'confirmed', result: { spaceSlug: slug } },
      });
      expect(await slugRow(slug)).toMatchObject({
        state: 'owned',
        web3_space_id: WEB3 + 5,
      });
    });

    it('a retry after an hour saves the first Space that landed, and signs no second one', async () => {
      const title = `Flow ${RUN} Twice`;
      const slug = `flow-${RUN}-twice`;
      const first = await prepared(title);
      expect(await approve(first)).toMatchObject({ ok: true });
      const tx = await sign(first, WEB3 + 7);
      await age(first, '61 minutes');
      const second = await prepared(title);
      landed = tx;
      try {
        const told = { ok: false, code: 'already_created' };
        expect(await approve(second)).toEqual(told);
        expect(await approve(second)).toEqual(told);
      } finally {
        landed = null;
      }
      expect((await statusRow(first)).status).toBe('confirmed');
      expect((await statusRow(second)).status).toBe('pending');
      expect(await spacesNamed(source, slug)).toEqual([
        { web3_space_id: WEB3 + 7 },
      ]);
    });

    it('one that landed late and could not be saved at first is saved by the next check, without its hash', async () => {
      const slug = `flow-${RUN}-second`;
      const where = await prepared(`Flow ${RUN} Second`);
      expect(await approve(where)).toMatchObject({ ok: true });
      const tx = await sign(where, WEB3 + 8);
      await age(where, '3 days');
      const real = conn.source as { transaction: unknown };
      const quiet = vi.spyOn(console, 'error').mockReturnValue(undefined);
      conn.source = new Proxy(real, {
        get: (target, key) => {
          if (key === 'transaction')
            return async () => {
              throw new Error('write refused');
            };
          const value = Reflect.get(target, key);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      try {
        await confirm(where, tx);
      } finally {
        conn.source = real;
        quiet.mockRestore();
      }
      // The search alone finds nothing here: only the saved transaction leads to it.
      expect(await feature.checkApproval(where, deps)).toMatchObject({
        view: { status: 'confirmed', result: { spaceSlug: slug } },
      });
    });

    it('one whose Space cannot be saved twice ends after 24 hours, and gives its name back', async () => {
      const slug = `flow-${RUN}-unsaved`;
      const where = await prepared(`Flow ${RUN} Unsaved`);
      expect(await approve(where)).toMatchObject({ ok: true });
      const tx = await sign(where, WEB3 + 6);
      await age(where, '25 hours');
      const real = conn.source as { transaction: unknown };
      const quiet = vi.spyOn(console, 'error').mockReturnValue(undefined);
      // Only the Space's own write fails; the operation can still be saved.
      conn.source = new Proxy(real, {
        get: (target, key) => {
          if (key === 'transaction')
            return async () => {
              throw new Error('write refused');
            };
          const value = Reflect.get(target, key);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      try {
        await confirm(where, tx);
        expect(await statusRow(where)).toMatchObject({
          status: 'submitted',
          error_code: 'write_failed',
        });
        expect(await slugRow(slug)).toMatchObject({ state: 'owned' });
        expect(await confirm(where, tx)).toMatchObject({
          view: { status: 'failed', error: { code: 'write_failed' } },
        });
      } finally {
        conn.source = real;
        quiet.mockRestore();
      }
      expect(await slugRow(slug)).toBeUndefined();
      // The Space exists on chain: which channel it came from stays on record.
      expect(await ownerOf(WEB3 + 6)).toBe(CHANNEL.id);
    });

    it('when the wallet fails, the person can ask again for the same name', async () => {
      const title = `Flow ${RUN} Again`;
      const first = await prepared(title);
      expect(await approve(first)).toMatchObject({ ok: true });
      expect(await feature.reportWalletError(first, deps)).toMatchObject({
        ok: true,
        status: 'unknown',
      });
      const second = await prepared(title);
      expect(await approve(second)).toMatchObject({ ok: true });
      expect(await slugRow(`flow-${RUN}-again`)).toMatchObject({
        channel_id: CHANNEL.id,
        operation_id: second.operationId,
      });
    });
  },
);
