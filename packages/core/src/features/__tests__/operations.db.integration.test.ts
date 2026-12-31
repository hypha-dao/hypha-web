import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

/**
 * App operations on two channels (#3010), on real databases: an operation is stored in the
 * database of the app's channel only, and the idempotency key, supersede, the open cap and the
 * slug check work there under real constraints and concurrency.
 *
 * Runs only when both are set, never against a shared, preview or production database:
 * - CHANNEL_TEST_PLATFORM_DATABASE_URL: a throwaway database with every migration applied (the
 *   platform, also the Hypha channel's data).
 * - CHANNEL_TEST_SOURCE_DATABASE_URL: another throwaway database with every migration applied, the
 *   second channel's data.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 30_000, hookTimeout: 300_000 });

const holder = vi.hoisted(() => ({
  platform: null as unknown,
  source: null as unknown,
}));
const SECOND_CHANNEL = '00000000-0000-4000-8000-000000000002';
const HYPHA = '00000000-0000-4000-8000-000000000001';
vi.mock('../../data-access/connection', () => ({
  connectionFor: ({ channelId }: { channelId?: string }) =>
    channelId === '00000000-0000-4000-8000-000000000002'
      ? holder.source
      : holder.platform,
}));

const PLATFORM_URL = process.env.CHANNEL_TEST_PLATFORM_DATABASE_URL;
const SOURCE_URL = process.env.CHANNEL_TEST_SOURCE_DATABASE_URL;
const RUN = `${Date.now() % 1_000_000}`;
const APP = `https://ops-app-${RUN}.example/cimd.json`;
const OTHER_APP = `https://ops-other-${RUN}.example/cimd.json`;
const PERSON_ID = 8_100_000 + Number(RUN);
const OTHER_PERSON_ID = PERSON_ID + 1;
const SUB = `did:test:ops-${RUN}`;
const TAKEN_SLUG = `taken-${RUN}`;

describe.skipIf(!PLATFORM_URL || !SOURCE_URL)(
  'app operations on two channels (databases)',
  () => {
    let platform: Pool;
    let source: Pool;
    let prepare: typeof import('../prepare-operation').prepareOperation;
    let getOperation: typeof import('../get-operation').getOperation;
    let n = 0;
    const take = async () => ({ ok: true as const });

    const caller = (over: { clientId?: string; personId?: number } = {}) =>
      ({
        kind: 'user',
        person: { id: over.personId ?? PERSON_ID, sub: SUB },
        address: null,
        via: {
          clientId: over.clientId ?? APP,
          scopes: ['spaces:read', 'spaces:create'],
          spaceGrants: null,
        },
      } as never);

    const run = (
      channelId: string,
      over: {
        key?: string;
        input?: Record<string, unknown>;
        clientId?: string;
        personId?: number;
        now?: Date;
      } = {},
    ) =>
      prepare(
        {
          type: 'space.create',
          input: over.input ?? {
            title: `Tide ${RUN}`,
            description: 'A test Space.',
            sandbox: true,
          },
          idempotencyKey: over.key ?? `key-${RUN}-${(n += 1)}`,
        },
        { actor: caller(over), channelId },
        {
          rateLimiter: { take },
          ...(over.now ? { now: () => over.now! } : {}),
        },
      );

    const rows = (pool: Pool, where = '') =>
      pool
        .query(
          `select id, status, expires_at, client_id, person_id from app_operations
            where client_id = any($1::text[]) ${where} order by created_at`,
          [[APP, OTHER_APP]],
        )
        .then((r) => r.rows);

    beforeAll(async () => {
      platform = new Pool({ connectionString: PLATFORM_URL, max: 4 });
      source = new Pool({ connectionString: SOURCE_URL, max: 8 });
      holder.platform = drizzle(platform);
      holder.source = drizzle(source);
      for (const pool of [platform, source]) {
        for (const id of [PERSON_ID, OTHER_PERSON_ID])
          await pool.query(
            `insert into people (id, sub, slug) values ($1, $2, $3)`,
            [id, `${SUB}-${id}`, `ops-${id}`],
          );
      }
      await source.query(
        `insert into spaces (title, slug, description) values ('Taken', $1, 'x')`,
        [TAKEN_SLUG],
      );
      ({ prepareOperation: prepare } = await import('../prepare-operation'));
      ({ getOperation } = await import('../get-operation'));
    });

    afterAll(async () => {
      for (const pool of [platform, source]) {
        if (!pool) continue;
        await pool.query(
          `delete from app_operations where client_id = any($1::text[])`,
          [[APP, OTHER_APP]],
        );
        await pool.query(`delete from people where id = any($1::int[])`, [
          [PERSON_ID, OTHER_PERSON_ID],
        ]);
      }
      await source?.query(`delete from spaces where slug = $1`, [TAKEN_SLUG]);
      await platform?.end();
      await source?.end();
    });

    it('has row level security on, with no policies, in both databases', async () => {
      for (const pool of [platform, source]) {
        const { rows: found } = await pool.query(
          `select c.relrowsecurity as rls,
                  (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
             from pg_class c where c.oid = 'public.app_operations'::regclass`,
        );
        expect(found).toEqual([{ rls: true, policies: 0 }]);
      }
    });

    it("stores the operation in the app's channel database only", async () => {
      const r = await run(SECOND_CHANNEL, { key: `only-${RUN}` });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const id = r.data.row.id;
      expect(
        (await source.query(`select 1 from app_operations where id = $1`, [id]))
          .rowCount,
      ).toBe(1);
      expect(
        (
          await platform.query(`select 1 from app_operations where id = $1`, [
            id,
          ])
        ).rowCount,
      ).toBe(0);
      // Read from the other channel, the operation does not exist.
      expect(
        await getOperation({ id }, { actor: caller(), channelId: HYPHA }),
      ).toMatchObject({ ok: false, code: 'not_found' });
      expect(
        await getOperation(
          { id },
          { actor: caller(), channelId: SECOND_CHANNEL },
        ),
      ).toMatchObject({ ok: true, data: { id, status: 'pending' } });
    });

    it('another app or another person reads not found', async () => {
      const r = await run(SECOND_CHANNEL, { key: `mine-${RUN}` });
      if (!r.ok) throw new Error('prepare failed');
      const id = r.data.row.id;
      expect(
        await getOperation(
          { id },
          { actor: caller({ clientId: OTHER_APP }), channelId: SECOND_CHANNEL },
        ),
      ).toMatchObject({ code: 'not_found' });
      expect(
        await getOperation(
          { id },
          {
            actor: caller({ personId: OTHER_PERSON_ID }),
            channelId: SECOND_CHANNEL,
          },
        ),
      ).toMatchObject({ code: 'not_found' });
    });

    it('the same key: same body replays, another body conflicts; ten at once store one', async () => {
      const key = `idem-${RUN}`;
      const first = await run(SECOND_CHANNEL, { key });
      const again = await run(SECOND_CHANNEL, { key });
      expect(again).toMatchObject({ ok: true, data: { replay: true } });
      if (!first.ok || !again.ok) throw new Error('prepare failed');
      expect(again.data.row.id).toBe(first.data.row.id);
      expect(
        await run(SECOND_CHANNEL, {
          key,
          input: { title: 'Other', description: 'x' },
        }),
      ).toMatchObject({
        ok: false,
        code: 'conflict',
        field: 'idempotency_key',
      });

      const raceKey = `race-${RUN}`;
      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          run(SECOND_CHANNEL, { key: raceKey, clientId: OTHER_APP }),
        ),
      );
      const ids = new Set(results.map((x) => (x.ok ? x.data.row.id : 'fail')));
      expect(ids.size).toBe(1);
      expect([...ids][0]).not.toBe('fail');
      expect(
        (
          await source.query(
            `select count(*)::int as c from app_operations where idempotency_key = $1`,
            [raceKey],
          )
        ).rows[0].c,
      ).toBe(1);
    });

    it('the same key from another app or on another channel is a new operation', async () => {
      const key = `shared-${RUN}`;
      const a = await run(SECOND_CHANNEL, { key, personId: OTHER_PERSON_ID });
      const b = await run(SECOND_CHANNEL, {
        key,
        personId: OTHER_PERSON_ID,
        clientId: OTHER_APP,
      });
      const c = await run(HYPHA, { key, personId: OTHER_PERSON_ID });
      if (!a.ok || !b.ok || !c.ok) throw new Error('prepare failed');
      expect(new Set([a.data.row.id, b.data.row.id, c.data.row.id]).size).toBe(
        3,
      );
      expect([a, b, c].every((x) => x.ok && !x.data.replay)).toBe(true);
    });

    it('a new prepare ends older pending ones of this app and person; signing ones stay open', async () => {
      await source.query(
        `delete from app_operations where client_id = $1 and person_id = $2`,
        [APP, PERSON_ID],
      );
      const first = await run(SECOND_CHANNEL);
      if (!first.ok) throw new Error('prepare failed');
      await source.query(
        `update app_operations set status = 'signing', approved_at = now() where id = $1`,
        [first.data.row.id],
      );
      const second = await run(SECOND_CHANNEL);
      const third = await run(SECOND_CHANNEL);
      if (!second.ok || !third.ok) throw new Error('prepare failed');
      const open = await rows(
        source,
        `and person_id = ${PERSON_ID} and client_id = '${APP}' and expires_at > now()`,
      );
      expect(open.map((r) => [r.id, r.status])).toEqual([
        [first.data.row.id, 'signing'],
        [third.data.row.id, 'pending'],
      ]);
      // The superseded one now reads expired.
      const superseded = await getOperation(
        { id: second.data.row.id },
        { actor: caller(), channelId: SECOND_CHANNEL },
      );
      if (!superseded.ok) throw new Error('read failed');
      expect(superseded.data.expiresAt.getTime()).toBeLessThanOrEqual(
        Date.now(),
      );
    });

    it('at most five open: four signing and one pending, then limit_reached', async () => {
      await source.query(
        `delete from app_operations where client_id = $1 and person_id = $2`,
        [APP, PERSON_ID],
      );
      for (let i = 0; i < 5; i += 1) {
        const r = await run(SECOND_CHANNEL);
        if (!r.ok) throw new Error('prepare failed');
        if (i < 4)
          await source.query(
            `update app_operations set status = 'signing' where id = $1`,
            [r.data.row.id],
          );
      }
      // The pending one is superseded by the next prepare, so the four signing ones and the new
      // pending one fill the cap; the one after that is refused.
      const fifth = await run(SECOND_CHANNEL);
      expect(fifth.ok).toBe(true);
      await source.query(
        `update app_operations set status = 'signing' where client_id = $1 and person_id = $2 and status = 'pending' and expires_at > now()`,
        [APP, PERSON_ID],
      );
      expect(await run(SECOND_CHANNEL)).toMatchObject({
        ok: false,
        code: 'limit_reached',
      });
      // A refused prepare leaves a pending one as it was: five signing plus a pending one (made
      // here directly) is over the cap, and the pending one stays open.
      await source.query(
        `insert into app_operations (id, client_id, person_id, type, input, idempotency_key, request_hash, status, expires_at)
         select 'op_limitpending0000000000000', client_id, person_id, type, input, 'limit-pending', request_hash, 'pending', now() + interval '1 hour'
         from app_operations where client_id = $1 and person_id = $2 and status = 'signing' limit 1`,
        [APP, PERSON_ID],
      );
      expect(await run(SECOND_CHANNEL)).toMatchObject({
        ok: false,
        code: 'limit_reached',
      });
      const kept = await rows(
        source,
        `and id = 'op_limitpending0000000000000' and expires_at > now()`,
      );
      expect(kept.map((r) => r.status)).toEqual(['pending']);
      // A sent one counts until its end.
      await source.query(
        `update app_operations set status = 'submitted', approved_at = now() where client_id = $1 and person_id = $2 and status = 'signing'`,
        [APP, PERSON_ID],
      );
      expect(await run(SECOND_CHANNEL)).toMatchObject({
        ok: false,
        code: 'limit_reached',
      });
      await source.query(
        `update app_operations set status = 'signing' where client_id = $1 and person_id = $2 and status = 'submitted'`,
        [APP, PERSON_ID],
      );
      // Signing past its window (unknown) no longer counts.
      await source.query(
        `update app_operations set expires_at = now() - interval '1 second' where client_id = $1 and person_id = $2 and status = 'signing'`,
        [APP, PERSON_ID],
      );
      expect((await run(SECOND_CHANNEL)).ok).toBe(true);
    });

    it('thirty in an hour per person, across apps and at once; the oldest leaves room', async () => {
      const wipe = () =>
        source.query(`delete from app_operations where person_id = $1`, [
          PERSON_ID,
        ]);
      await wipe();
      const seed = (count: number, minutesAgo: number) =>
        source.query(
          `insert into app_operations (id, client_id, person_id, type, input, idempotency_key, request_hash, status, expires_at, created_at)
           select 'op_hour_' || $4 || '_' || i, case when i % 2 = 0 then $1 else $2 end, $3::int, 'space.create', '{}', 'hour-' || $4 || '-' || i, 'x', 'rejected', now(), now() - make_interval(mins => $4::int)
             from generate_series(1, $5::int) i`,
          [APP, OTHER_APP, PERSON_ID, `${minutesAgo}`, count],
        );
      await seed(5, 61);
      await seed(1, 50);
      await seed(26, 20);
      // 27 in the last hour. Ten at once, from two apps: three fit.
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          run(SECOND_CHANNEL, { clientId: i % 2 ? APP : OTHER_APP }),
        ),
      );
      expect(results.filter((r) => r.ok)).toHaveLength(3);
      const refused = results.find((r) => !r.ok) as unknown as {
        code: string;
        retryAfterSeconds: number;
      };
      expect(refused.code).toBe('rate_limited');
      // The one made 50 minutes ago is the next to leave.
      expect(refused.retryAfterSeconds).toBeGreaterThan(590);
      expect(refused.retryAfterSeconds).toBeLessThanOrEqual(600);
      // A key already seen still answers, and another person has their own hour.
      expect(
        await run(SECOND_CHANNEL, { personId: OTHER_PERSON_ID }),
      ).toMatchObject({ ok: true });
      expect(
        (
          await run(SECOND_CHANNEL, {
            now: new Date(Date.now() + 11 * 60_000),
          })
        ).ok,
      ).toBe(true);
      await wipe();
    });

    it('a slug taken in the channel conflicts; the same slug is free in another channel', async () => {
      const input = { title: 'Taken', description: 'x', slug: TAKEN_SLUG };
      expect(await run(SECOND_CHANNEL, { input })).toMatchObject({
        ok: false,
        code: 'conflict',
        field: 'slug',
      });
      expect((await run(HYPHA, { input, personId: OTHER_PERSON_ID })).ok).toBe(
        true,
      );
    });

    it('the table refuses a status that is only ever derived, and a user operation confirmed twice', async () => {
      await expect(
        source.query(
          `insert into app_operations (id, client_id, person_id, type, input, idempotency_key, request_hash, status, expires_at)
           values ($1, $2, $3, 'space.create', '{}', $4, 'h', 'expired', now())`,
          [`op_bad_${RUN}`, APP, PERSON_ID, `bad-${RUN}`],
        ),
      ).rejects.toMatchObject({ code: '23514' });
      // Two operations may share a transaction (a bundle), and a reported hash is not a claim;
      // only one operation can be confirmed by a user operation.
      const insert = (id: string, key: string, userOpHash: string) =>
        source.query(
          `insert into app_operations (id, client_id, person_id, type, input, idempotency_key, request_hash, status, expires_at, tx_hash, user_op_hash)
           values ($1, $2, $3, 'space.create', '{}', $4, 'h', 'submitted', now(), $5, $6)`,
          [id, APP, PERSON_ID, key, `0xtx${RUN}`, userOpHash],
        );
      await insert(`op_tx1_${RUN}`, `tx1-${RUN}`, `0xop1${RUN}`);
      await insert(`op_tx2_${RUN}`, `tx2-${RUN}`, `0xop2${RUN}`);
      await insert(`op_tx3_${RUN}`, `tx3-${RUN}`, `0xop1${RUN}`);
      const confirm = (id: string) =>
        source.query(
          `update app_operations set status = 'confirmed' where id = $1`,
          [id],
        );
      await confirm(`op_tx1_${RUN}`);
      await expect(confirm(`op_tx3_${RUN}`)).rejects.toMatchObject({
        code: '23505',
      });
    });

    it('a grant ceiling may hold spaces:create now, and still no unknown scope', async () => {
      const channel = (
        await platform.query(`select id from channels where slug = 'hypha'`)
      ).rows[0]?.id;
      expect(channel).toBeTruthy();
      const client = `ceiling-test-${RUN}`;
      try {
        await platform.query(
          `insert into channel_client_grants (channel_id, client_id, scope_ceiling, status)
           values ($1, $2, array['spaces:read', 'spaces:create'], 'pending')`,
          [channel, client],
        );
        await expect(
          platform.query(
            `update channel_client_grants set scope_ceiling = array['spaces:read', 'spaces:destroy'] where client_id = $1`,
            [client],
          ),
        ).rejects.toMatchObject({ code: '23514' });
      } finally {
        await platform.query(
          `delete from channel_client_grants where client_id = $1`,
          [client],
        );
      }
    });
  },
);
