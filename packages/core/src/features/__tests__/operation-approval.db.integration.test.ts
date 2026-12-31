import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

/**
 * The approval page's writes and the confirm (#3010) on real databases: each step is one
 * conditional update that cannot be taken twice, a hash can belong to one operation only, and the
 * confirm writes the Space and `confirmed` together in the channel's database, or nothing.
 *
 * Runs only when both are set, never against a shared, preview or production database:
 * - CHANNEL_TEST_PLATFORM_DATABASE_URL: a throwaway database with every migration applied.
 * - CHANNEL_TEST_SOURCE_DATABASE_URL: another throwaway database with every migration applied, the
 *   channel's data.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 30_000, hookTimeout: 300_000 });

const PLATFORM_URL = process.env.CHANNEL_TEST_PLATFORM_DATABASE_URL;
const SOURCE_URL = process.env.CHANNEL_TEST_SOURCE_DATABASE_URL;
const RUN = `${Date.now() % 1_000_000}`;
const APP = `https://approve-app-${RUN}.example/cimd.json`;
const PERSON_ID = 8_200_000 + Number(RUN);
const OTHER_PERSON_ID = PERSON_ID + 1;
const WEB3_ID = 900_000_000 + Number(RUN);
const CREATOR = '0xAbC0000000000000000000000000000000000001' as const;
const hex = (seed: string) =>
  `0x${Buffer.from(`${seed}-${RUN}`)
    .toString('hex')
    .padEnd(64, '0')
    .slice(0, 64)}` as `0x${string}`;

describe.skipIf(!PLATFORM_URL || !SOURCE_URL)(
  'approval steps and confirm (databases)',
  () => {
    let platform: Pool;
    let source: Pool;
    let s: typeof import('../../app-operations/server/approval-store');
    let db: { db: never };
    let platformDb: { db: never };
    let n = 0;

    /** A fresh operation in the given state, straight into the table. */
    const seed = async (
      pool: Pool,
      over: {
        status?: string;
        expiresInMs?: number;
        userOpHash?: string | null;
        slug?: string;
        personId?: number;
      } = {},
    ) => {
      n += 1;
      const id = `op_test${RUN}${String(n).padStart(4, '0')}`;
      const slug = over.slug ?? `approve-${RUN}-${n}`;
      await pool.query(
        `insert into app_operations
           (id, client_id, person_id, type, input, idempotency_key, request_hash, status,
            expires_at, approved_at, user_op_hash)
         values ($1, $2, $3, 'space.create', $4, $5, 'h', $6, now() + ($7 || ' milliseconds')::interval,
                 case when $6 = 'pending' then null else now() end, $8)`,
        [
          id,
          APP,
          over.personId ?? PERSON_ID,
          JSON.stringify({
            title: `Tide ${n}`,
            description: 'x',
            slug,
            sandbox: true,
          }),
          `k-${RUN}-${n}`,
          over.status ?? 'pending',
          String(over.expiresInMs ?? 60_000),
          over.userOpHash ?? null,
        ],
      );
      return { id, slug };
    };
    const row = async (pool: Pool, id: string) =>
      (await pool.query(`select * from app_operations where id = $1`, [id]))
        .rows[0];
    const now = () => new Date();

    beforeAll(async () => {
      platform = new Pool({ connectionString: PLATFORM_URL, max: 4 });
      source = new Pool({ connectionString: SOURCE_URL, max: 8 });
      db = { db: drizzle(source) as never };
      platformDb = { db: drizzle(platform) as never };
      for (const pool of [platform, source])
        for (const id of [PERSON_ID, OTHER_PERSON_ID])
          await pool.query(
            `insert into people (id, sub, slug) values ($1, $2, $3)`,
            [id, `did:test:approve-${RUN}-${id}`, `approve-${id}`],
          );
      s = await import('../../app-operations/server/approval-store');
    });

    afterAll(async () => {
      for (const pool of [platform, source]) {
        if (!pool) continue;
        await pool.query(`delete from app_operations where client_id = $1`, [
          APP,
        ]);
        await pool.query(
          `delete from events where reference_entity = 'space' and reference_id in
             (select id from spaces where slug like $1 or web3_space_id between $2 and $3)`,
          [`approve-${RUN}-%`, WEB3_ID, WEB3_ID + 100],
        );
        await pool.query(
          `delete from spaces where slug like $1 or web3_space_id between $2 and $3`,
          [`approve-${RUN}-%`, WEB3_ID, WEB3_ID + 100],
        );
        await pool.query(`delete from people where id = any($1::int[])`, [
          [PERSON_ID, OTHER_PERSON_ID],
        ]);
      }
      await platform?.end();
      await source?.end();
    });

    it('approve is a single-use claim, even when raced', async () => {
      const { id } = await seed(source);
      const until = new Date(Date.now() + 600_000);
      const results = await Promise.all(
        Array.from({ length: 6 }, () =>
          s.claimForSigning(
            { id, personId: PERSON_ID },
            { now: now(), signingUntil: until },
            db,
          ),
        ),
      );
      expect(results.filter(Boolean)).toHaveLength(1);
      const r = await row(source, id);
      expect(r.status).toBe('signing');
      expect(r.approved_at).not.toBeNull();
    });

    it("refuses another person's operation, an expired one, and one in another database", async () => {
      const { id } = await seed(source);
      const until = new Date(Date.now() + 600_000);
      expect(
        await s.claimForSigning(
          { id, personId: OTHER_PERSON_ID },
          { now: now(), signingUntil: until },
          db,
        ),
      ).toBe(false);
      const expired = await seed(source, { expiresInMs: -1_000 });
      expect(
        await s.claimForSigning(
          { id: expired.id, personId: PERSON_ID },
          { now: now(), signingUntil: until },
          db,
        ),
      ).toBe(false);
      expect(
        await s.claimForSigning(
          { id, personId: PERSON_ID },
          { now: now(), signingUntil: until },
          platformDb,
        ),
      ).toBe(false);
      expect(await s.selectOperationById(id, platformDb)).toBeNull();
    });

    it('saves the user operation hash once per operation', async () => {
      const a = await seed(source, { status: 'signing' });
      const b = await seed(source, { status: 'signing' });
      const hash = hex('userop-a');
      expect(
        await s.recordUserOpHash(
          { id: a.id, personId: PERSON_ID },
          { hash, now: now() },
          db,
        ),
      ).toBe('recorded');
      expect((await row(source, a.id)).status).toBe('submitted');
      expect(
        await s.recordUserOpHash(
          { id: a.id, personId: PERSON_ID },
          { hash: hex('userop-other'), now: now() },
          db,
        ),
      ).toBe('not_signing');
      expect(
        await s.recordUserOpHash(
          { id: b.id, personId: PERSON_ID },
          { hash: hex('userop-b'), now: now() },
          db,
        ),
      ).toBe('recorded');
    });

    it('a sent operation ends 24 hours after its approval; a hash after that is refused', async () => {
      const approve = (id: string, ago: string) =>
        source.query(
          `update app_operations set approved_at = now() - $2::interval where id = $1`,
          [id, ago],
        );
      const record = (id: string, seedName: string) =>
        s.recordUserOpHash(
          { id, personId: PERSON_ID },
          { hash: hex(seedName), now: now() },
          db,
        );
      const late = await seed(source, { status: 'signing' });
      await approve(late.id, '23 hours');
      expect(await record(late.id, 'userop-late')).toBe('recorded');
      const saved = await row(source, late.id);
      expect(saved.expires_at.getTime() - saved.approved_at.getTime()).toBe(
        24 * 60 * 60_000,
      );
      const over = await seed(source, { status: 'signing' });
      await approve(over.id, '25 hours');
      expect(await record(over.id, 'userop-over')).toBe('not_signing');
      expect((await row(source, over.id)).status).toBe('signing');
    });

    it("a hash reported on the wrong operation does not keep it from the rightful one's", async () => {
      const hash = hex('userop-shared');
      const record = (id: string, personId: number) =>
        s.recordUserOpHash({ id, personId }, { hash, now: now() }, db);
      const wrong = await seed(source, {
        status: 'signing',
        personId: OTHER_PERSON_ID,
      });
      const right = await seed(source, { status: 'signing' });
      expect(await record(wrong.id, OTHER_PERSON_ID)).toBe('recorded');
      expect(await record(right.id, PERSON_ID)).toBe('recorded');
      await s.failOperation(
        wrong.id,
        { code: 'verification_failed', txHash: hex('tx-30'), now: now() },
        db,
      );
      expect(
        (
          await s.confirmSpaceCreate(
            { id: right.id },
            space(right.slug, 30),
            { now: now() },
            db,
          )
        ).kind,
      ).toBe('confirmed');
      // Confirmed: now it is that operation's alone.
      const late = await seed(source, { status: 'signing' });
      expect(await record(late.id, PERSON_ID)).toBe('hash_in_use');
      expect((await row(source, late.id)).status).toBe('signing');
    });

    it('a check saves its time; the search position only moves forward, and only while submitted', async () => {
      const { id } = await seed(source, {
        status: 'submitted',
        userOpHash: hex('userop-search'),
      });
      const at = async () => Number((await row(source, id)).search_block);
      const checkedAt = new Date('2026-12-30T10:00:00.000Z');
      expect((await row(source, id)).checked_at).toBeNull();
      await s.saveCheck(id, { checkedAt }, db);
      expect(await row(source, id)).toMatchObject({
        checked_at: checkedAt,
        search_block: null,
      });
      await s.saveCheck(id, { checkedAt: now(), searchBlock: 71_245_506 }, db);
      expect(await at()).toBe(71_245_506);
      await s.saveCheck(id, { checkedAt: now(), searchBlock: 100 }, db);
      expect(await at()).toBe(71_245_506);
      // An older check saved last does not move the time back.
      const before = (await row(source, id)).checked_at;
      await s.saveCheck(id, { checkedAt }, db);
      expect((await row(source, id)).checked_at).toEqual(before);
      expect((await s.selectOperationById(id, db))?.searchBlock).toBe(
        71_245_506,
      );
      await source.query(
        `update app_operations set status = 'failed' where id = $1`,
        [id],
      );
      await s.saveCheck(id, { checkedAt: now(), searchBlock: 71_300_000 }, db);
      expect(await at()).toBe(71_245_506);
    });

    it('an older check that ends the operation does not move the check time back', async () => {
      const newer = new Date(Date.now() + 60_000);
      const checked = async (name: string) => {
        const op = await seed(source, {
          status: 'submitted',
          userOpHash: hex(`userop-${name}`),
        });
        await s.saveCheck(op.id, { checkedAt: newer }, db);
        return op;
      };
      const failed = await checked('older-failed');
      await s.failOperation(
        failed.id,
        { code: 'timed_out', txHash: null, now: now() },
        db,
      );
      expect(await row(source, failed.id)).toMatchObject({
        status: 'failed',
        checked_at: newer,
      });
      const saved = await checked('older-saved');
      await s.confirmSpaceCreate(
        { id: saved.id },
        space(saved.slug, 41),
        { now: now() },
        db,
      );
      expect(await row(source, saved.id)).toMatchObject({
        status: 'confirmed',
        checked_at: newer,
      });
    });

    it('a wallet error closes the window without ending the operation', async () => {
      const { id } = await seed(source, { status: 'signing' });
      expect(
        await s.recordWalletError(
          { id, personId: PERSON_ID },
          { now: now() },
          db,
        ),
      ).toBe(true);
      const r = await row(source, id);
      expect(r.status).toBe('signing');
      expect(r.error_code).toBe('wallet_error');
      expect(new Date(r.expires_at).getTime()).toBeLessThanOrEqual(Date.now());
    });

    it('cancel only while pending', async () => {
      const { id } = await seed(source);
      expect(
        await s.rejectOperation(
          { id, personId: PERSON_ID },
          { now: now() },
          db,
        ),
      ).toBe(true);
      expect(
        await s.rejectOperation(
          { id, personId: PERSON_ID },
          { now: now() },
          db,
        ),
      ).toBe(false);
      expect((await row(source, id)).status).toBe('rejected');
    });

    const space = (slug: string, k: number) => ({
      title: `Tide ${k}`,
      description: 'x',
      slug,
      sandbox: true,
      web3SpaceId: WEB3_ID + k,
      executor: `0x${(WEB3_ID + k)
        .toString(16)
        .padStart(40, '0')}` as `0x${string}`,
      creator: CREATOR,
      txHash: hex(`tx-${k}`),
    });

    it('confirm writes the Space and confirmed together, once', async () => {
      const { id, slug } = await seed(source, {
        status: 'submitted',
        userOpHash: hex('userop-c'),
      });
      const first = await s.confirmSpaceCreate(
        { id },
        space(slug, 1),
        { now: now() },
        db,
      );
      expect(first.kind).toBe('confirmed');
      const r = await row(source, id);
      expect(r.status).toBe('confirmed');
      expect(r.tx_hash).toBe(space(slug, 1).txHash.toLowerCase());
      const spaces = await source.query(
        `select id, slug, web3_space_id, web3_address, flags from spaces where slug = $1`,
        [slug],
      );
      expect(spaces.rows).toHaveLength(1);
      expect(spaces.rows[0].web3_space_id).toBe(WEB3_ID + 1);
      expect(spaces.rows[0].flags).toEqual(['sandbox']);
      expect(r.result).toEqual({
        spaceId: spaces.rows[0].id,
        spaceSlug: slug,
        web3SpaceId: WEB3_ID + 1,
      });
      // The creator's join, as the Hypha app's create flow records it.
      const joins = await source.query(
        `select type, params from events where reference_entity = 'space' and reference_id = $1`,
        [spaces.rows[0].id],
      );
      expect(joins.rows).toEqual([
        { type: 'joinSpace', params: { memberAddress: CREATOR } },
      ]);
      // Only in the channel's database.
      expect(
        (await platform.query(`select 1 from spaces where slug = $1`, [slug]))
          .rowCount,
      ).toBe(0);
      // Again: nothing more.
      expect(
        (await s.confirmSpaceCreate({ id }, space(slug, 1), { now: now() }, db))
          .kind,
      ).toBe('not_submitted');
      expect(
        (await source.query(`select 1 from spaces where slug = $1`, [slug]))
          .rowCount,
      ).toBe(1);
    });

    it('confirm writes nothing when the slug or the on-chain id is taken', async () => {
      const a = await seed(source, {
        status: 'submitted',
        userOpHash: hex('userop-d'),
      });
      await source.query(
        `insert into spaces (title, slug, description) values ('Taken', $1, 'x')`,
        [a.slug],
      );
      expect(
        (
          await s.confirmSpaceCreate(
            { id: a.id },
            space(a.slug, 2),
            { now: now() },
            db,
          )
        ).kind,
      ).toBe('slug_taken');
      expect((await row(source, a.id)).status).toBe('submitted');

      await source.query(
        `insert into spaces (title, slug, description, web3_space_id) values ('Other', $1, 'x', $2)`,
        [`approve-${RUN}-onchain`, WEB3_ID + 20],
      );
      const b = await seed(source, {
        status: 'submitted',
        userOpHash: hex('userop-e'),
      });
      expect(
        (
          await s.confirmSpaceCreate(
            { id: b.id },
            { ...space(b.slug, 3), web3SpaceId: WEB3_ID + 20 },
            { now: now() },
            db,
          )
        ).kind,
      ).toBe('space_exists');
    });

    it('two operations in one transaction are both confirmed (a bundle)', async () => {
      const txHash = hex('tx-bundle');
      for (const k of [4, 5]) {
        const c = await seed(source, {
          status: 'submitted',
          userOpHash: hex(`userop-bundle-${k}`),
        });
        expect(
          (
            await s.confirmSpaceCreate(
              { id: c.id },
              { ...space(c.slug, k), txHash },
              { now: now() },
              db,
            )
          ).kind,
        ).toBe('confirmed');
        expect((await row(source, c.id)).tx_hash).toBe(txHash.toLowerCase());
        expect(
          (await source.query(`select 1 from spaces where slug = $1`, [c.slug]))
            .rowCount,
        ).toBe(1);
      }
    });

    it('failOperation ends a submitted operation and keeps the on-chain id', async () => {
      const { id } = await seed(source, {
        status: 'submitted',
        userOpHash: hex('userop-g'),
      });
      expect(
        await s.failOperation(
          id,
          {
            code: 'slug_taken',
            txHash: hex('tx-g'),
            web3SpaceId: WEB3_ID + 9,
            now: now(),
          },
          db,
        ),
      ).toBe(true);
      const r = await row(source, id);
      expect(r.status).toBe('failed');
      expect(r.error_code).toBe('slug_taken');
      expect(r.result).toEqual({
        spaceId: null,
        spaceSlug: null,
        web3SpaceId: WEB3_ID + 9,
      });
      expect(
        await s.failOperation(
          id,
          { code: 'chain_failed', txHash: null, now: now() },
          db,
        ),
      ).toBe(false);
    });
  },
);
