import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

/**
 * A person across two databases (#2781, K155), where one numeric person id is two different
 * people. Only the token subject crosses; the channel's own row gives the local id.
 *
 * Runs only when both are set, never against a shared, preview or production database:
 * - CHANNEL_TEST_PLATFORM_DATABASE_URL: a throwaway database with the app schema.
 * - CHANNEL_TEST_SOURCE_DATABASE_URL: another one, the second channel's data.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 30_000, hookTimeout: 300_000 });

const holder = vi.hoisted(() => ({
  platform: null as unknown,
  source: null as unknown,
}));
// No channel is the platform database; a channel is its own.
vi.mock('../../data-access/connection', () => ({
  connectionFor: ({ channelId }: { channelId?: string }) =>
    channelId === undefined ? holder.platform : holder.source,
}));
// Space visibility is read from the chain; every test Space is public here.
vi.mock('../../access/viewer-access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../access/viewer-access')>()),
  getSpaceLevels: async (ids: number[]) =>
    new Map(ids.map((id) => [id, { discoverability: 0, access: 0 }])),
}));
// Space rights are not what is under test (they are read from the chain).
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: async () => ({ ok: true }),
}));

const PLATFORM_URL = process.env.CHANNEL_TEST_PLATFORM_DATABASE_URL;
const SOURCE_URL = process.env.CHANNEL_TEST_SOURCE_DATABASE_URL;
const RUN = Date.now() % 1_000_000;
const CHANNEL_ID = '11111111-1111-4111-8111-111111111111';
const CLIENT = 'https://client.example/meta.json';
const ALICE = `did:test:alice-${RUN}`;
const BOB = `did:test:bob-${RUN}`;
const CAROL = `did:test:carol-${RUN}`;
/** On the platform only, with a full profile: their channel row is created by a request. */
const DAVE = `did:test:dave-${RUN}`;
const EVE = `did:test:eve-${RUN}`;
/** Alice's id on the platform is Bob's id in the channel's database. */
const SHARED_ID = 1_000_000 + RUN;
const ALICE_LOCAL_ID = 3_000_000 + RUN;
const CAROL_ID = 4_000_000 + RUN;
const DAVE_ID = 6_000_000 + RUN;
const EVE_ID = 7_000_000 + RUN;

describe.skipIf(!PLATFORM_URL || !SOURCE_URL)(
  'a person on a second channel (databases)',
  () => {
    let platform: Pool;
    let source: Pool;
    let spaceId: number;

    beforeAll(async () => {
      platform = new Pool({ connectionString: PLATFORM_URL });
      source = new Pool({ connectionString: SOURCE_URL });
      const { schema } = await import('@hypha-platform/storage-postgres');
      holder.platform = drizzle(platform, { schema });
      holder.source = drizzle(source, { schema });

      const person = (pool: Pool, id: number, sub: string) =>
        pool.query(`insert into people (id, sub, slug) values ($1, $2, $3)`, [
          id,
          sub,
          `p-${id}-${sub.slice(9)}`,
        ]);
      await person(platform, SHARED_ID, ALICE);
      await person(platform, CAROL_ID, CAROL);
      for (const [id, sub] of [
        [DAVE_ID, DAVE],
        [EVE_ID, EVE],
      ] as const)
        await platform.query(
          `insert into people (id, sub, slug, name, surname, email, avatar_url, web3_address)
           values ($1, $2, $3, 'Dee', 'Vee', $4, 'https://img.example/a.png', $5)`,
          [
            id,
            sub,
            `p-${id}`,
            `${id}@example.org`,
            `0x${id.toString(16).padStart(40, '0')}`,
          ],
        );
      await person(source, SHARED_ID, BOB);
      await person(source, ALICE_LOCAL_ID, ALICE);

      spaceId = (
        await source.query(
          `insert into spaces (title, slug, web3_space_id) values ($1, $1, $2) returning id`,
          [`k155-${RUN}`, RUN],
        )
      ).rows[0].id;
      // Both are Bob's: the signal he created and the quest he leads.
      await source.query(
        `insert into coherences (title, description, type, origin_kind, creator_id, space_id, slug)
         values ('Bob signal', 'Text', 'Need', 'app', $1, $2, $3)`,
        [SHARED_ID, spaceId, `signal-${RUN}`],
      );
      await source.query(
        `insert into space_quests (uid, space_id, slug, name, origin_kind, status, lead_person_id)
         values ($4, $1, $2, 'Bob quest', 'app', 'active', $3)`,
        [spaceId, `quest-${RUN}`, SHARED_ID, `quest_${RUN}`],
      );
      // The first load of the feature modules takes many seconds under vitest: not part of a test.
      await import('../create-signal');
    });

    afterAll(async () => {
      await source?.query(`delete from coherences where space_id = $1`, [
        spaceId,
      ]);
      await source?.query(`delete from space_quests where space_id = $1`, [
        spaceId,
      ]);
      await source?.query(`delete from spaces where id = $1`, [spaceId]);
      await source?.query(`delete from people where sub = any($1::text[])`, [
        [DAVE, EVE],
      ]);
      const ids = [SHARED_ID, ALICE_LOCAL_ID, CAROL_ID, DAVE_ID, EVE_ID];
      for (const pool of [source, platform]) {
        await pool?.query(`delete from people where id = any($1::int[])`, [
          ids,
        ]);
        await pool?.end();
      }
    });

    const bind = async (
      sub: string,
      onMissing: 'create' | 'refuse' = 'refuse',
    ) => {
      const { resolveCaller, bindCallerToChannel } = await import(
        '../../access/resolve-caller'
      );
      const resolved = await resolveCaller({
        kind: 'user',
        sub,
        clientId: CLIENT,
        scopes: ['signals:write', 'quests:write'],
      });
      if (!resolved.ok) throw new Error('no platform person');
      return {
        identity: resolved.caller.identity,
        bound: await bindCallerToChannel(resolved.caller, CHANNEL_ID, {
          onMissing,
        }),
      };
    };
    const write = async (sub: string) => {
      const { bound } = await bind(sub, 'create');
      if (!bound.ok) throw new Error('not on the channel');
      const { mcpClientOrigin } = await import('../../origin');
      return {
        actor: bound.caller,
        channelId: CHANNEL_ID,
        origin: mcpClientOrigin({ clientId: CLIENT, clientName: null }),
      };
    };
    /** The channel's creator (id `SHARED_ID` there), who has no platform row in this test. */
    const creator = async () => {
      const ctx = await write(ALICE);
      const person = { ...ctx.actor.person, id: SHARED_ID };
      return { ...ctx, actor: { ...ctx.actor, person } };
    };
    const rateLimiter = { take: async () => ({ ok: true as const }) };

    it("binds to the channel's own row, never to the platform's number", async () => {
      const { identity, bound } = await bind(ALICE);
      expect(identity).not.toHaveProperty('id');
      expect(bound).toMatchObject({
        ok: true,
        caller: { person: { id: ALICE_LOCAL_ID } },
      });
    });

    it('refuses a person with no row on the channel', async () => {
      const { bound } = await bind(CAROL);
      expect(bound).toMatchObject({
        ok: false,
        code: 'no_profile',
        message: 'You have not taken part in this substrate yet.',
      });
    });

    const rowsOf = async (sub: string) =>
      (
        await source.query(
          `select id, sub, slug, name, surname, nickname, email, avatar_url, web3_address
           from people where sub = $1`,
          [sub],
        )
      ).rows;

    it('a refused request, or one that only looks, writes no row', async () => {
      expect(await bind(DAVE, 'refuse')).toMatchObject({
        bound: { ok: false, code: 'no_profile' },
      });
      expect(await rowsOf(DAVE)).toEqual([]);
    });

    it('the first authorized request writes the row once, with the subject only; the next reuses it', async () => {
      const info = vi
        .spyOn(console, 'info')
        .mockImplementation(() => undefined);
      const first = await bind(DAVE, 'create');
      expect(first.bound.ok).toBe(true);
      const rows = await rowsOf(DAVE);
      expect(rows).toEqual([
        {
          id: expect.any(Number),
          sub: DAVE,
          slug: null,
          name: null,
          surname: null,
          nickname: null,
          email: null,
          avatar_url: null,
          web3_address: null,
        },
      ]);
      const localId = rows[0].id;
      // The local id is the channel's; identity, address and profile stay the platform's.
      expect(localId).not.toBe(DAVE_ID);
      expect(first.bound).toMatchObject({
        ok: true,
        caller: {
          person: { id: localId, name: 'Dee' },
          address: `0x${DAVE_ID.toString(16).padStart(40, '0')}`,
        },
      });
      expect(info).toHaveBeenCalledTimes(1);
      expect(info.mock.calls[0]![1]).toEqual({
        channelId: CHANNEL_ID,
        personId: localId,
      });

      const second = await bind(DAVE, 'create');
      expect(second.bound).toMatchObject({
        ok: true,
        caller: { person: { id: localId } },
      });
      expect(await rowsOf(DAVE)).toHaveLength(1);
      expect(info).toHaveBeenCalledTimes(1);
      info.mockRestore();
    });

    it('the row is written in a channel database whose people table lacks newer columns', async () => {
      // A schema of its own, with the people table as it was before the later profile columns.
      const lag = `lag_${RUN}`;
      await source.query(`create schema ${lag}`);
      const lagging = new Pool({
        connectionString: SOURCE_URL,
        options: `-c search_path=${lag}`,
      });
      try {
        await lagging.query(
          `create table people (id serial primary key, sub text unique, slug text unique,
             name text, surname text, nickname text, email text unique, avatar_url text,
             web3_address text, created_at timestamp default now(), updated_at timestamp)`,
        );
        const { schema } = await import('@hypha-platform/storage-postgres');
        const { insertPersonSubIfNone } = await import(
          '../../people/server/queries'
        );
        const db = drizzle(lagging, { schema }) as never;
        const first = await insertPersonSubIfNone({ sub: DAVE }, { db });
        expect(first).toEqual({ id: expect.any(Number), created: true });
        expect(await insertPersonSubIfNone({ sub: DAVE }, { db })).toEqual({
          id: first.id,
          created: false,
        });
      } finally {
        await lagging.end();
        await source.query(`drop schema ${lag} cascade`);
      }
    });

    it('concurrent first requests make one row', async () => {
      const info = vi
        .spyOn(console, 'info')
        .mockImplementation(() => undefined);
      const results = await Promise.all(
        Array.from({ length: 8 }, () => bind(EVE, 'create')),
      );
      const rows = await rowsOf(EVE);
      expect(rows).toHaveLength(1);
      for (const r of results)
        expect(r.bound).toMatchObject({
          ok: true,
          caller: { person: { id: rows[0].id } },
        });
      expect(info).toHaveBeenCalledTimes(1);
      info.mockRestore();
    });

    it('a signal by a person with only the created row reads without a name, not "null"', async () => {
      const { createSignal } = await import('../create-signal');
      const { listSignals } = await import('../list-signals');
      const created = await createSignal(
        {
          spaceSlug: `k155-${RUN}`,
          type: 'Need',
          title: 'Dave signal',
          description: 'Text',
        },
        await write(DAVE),
        { rateLimiter },
      );
      expect(created).toMatchObject({ ok: true });
      const listed = await listSignals(
        { spaceSlug: `k155-${RUN}`, paging: { offset: 0, limit: 20 } } as never,
        await write(DAVE),
      );
      expect(listed.ok).toBe(true);
      const mine = (
        listed as {
          data: { items: { title: string; creatorName: string | null }[] };
        }
      ).data.items.find((item) => item.title === 'Dave signal');
      expect(mine).toMatchObject({ creatorName: null });
      expect(JSON.stringify(mine)).not.toContain('"null"');
    });

    it('the creator-only signal update refuses the person who only shares the number', async () => {
      const { updateSignal } = await import('../update-signal');
      const input = {
        spaceSlug: `k155-${RUN}`,
        signalSlug: `signal-${RUN}`,
        title: 'Changed',
      };
      expect(
        await updateSignal(input, await write(ALICE), { rateLimiter }),
      ).toMatchObject({ ok: false, code: 'creator_only' });
      // The control: the channel's own creator may.
      expect(
        await updateSignal(input, await creator(), {
          rateLimiter,
        }),
      ).toMatchObject({ ok: true });
    });

    it('the quest update refuses the person who only shares the number', async () => {
      const { postQuestUpdate } = await import('../post-quest-update');
      expect(
        await postQuestUpdate(
          {
            spaceSlug: `k155-${RUN}`,
            questSlug: `quest-${RUN}`,
            text: 'Done',
          },
          await write(ALICE),
          { rateLimiter },
        ),
      ).toMatchObject({ ok: false, code: 'forbidden' });
    });
  },
);
