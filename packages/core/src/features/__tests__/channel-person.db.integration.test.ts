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
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const holder = vi.hoisted(() => ({
  platform: null as unknown,
  source: null as unknown,
}));
// No channel is the platform database; a channel is its own.
vi.mock('../../data-access/connection', () => ({
  connectionFor: ({ channelId }: { channelId?: string }) =>
    channelId === undefined ? holder.platform : holder.source,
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
/** Alice's id on the platform is Bob's id in the channel's database. */
const SHARED_ID = 1_000_000 + RUN;
const ALICE_LOCAL_ID = 3_000_000 + RUN;
const CAROL_ID = 4_000_000 + RUN;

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
        `insert into space_quests (space_id, slug, name, origin_kind, status, lead_person_id)
         values ($1, $2, 'Bob quest', 'app', 'active', $3)`,
        [spaceId, `quest-${RUN}`, SHARED_ID],
      );
    });

    afterAll(async () => {
      await source?.query(`delete from coherences where space_id = $1`, [
        spaceId,
      ]);
      await source?.query(`delete from space_quests where space_id = $1`, [
        spaceId,
      ]);
      await source?.query(`delete from spaces where id = $1`, [spaceId]);
      const ids = [SHARED_ID, ALICE_LOCAL_ID, CAROL_ID];
      for (const pool of [source, platform]) {
        await pool?.query(`delete from people where id = any($1::int[])`, [
          ids,
        ]);
        await pool?.end();
      }
    });

    const bind = async (sub: string) => {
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
        bound: await bindCallerToChannel(resolved.caller, CHANNEL_ID),
      };
    };
    const write = async (sub: string) => {
      const { bound } = await bind(sub);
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
      expect(identity.platformId).toBe(SHARED_ID);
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
