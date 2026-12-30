import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

/**
 * The v2 reads on two channels (#3009), on real databases: each app's token is served on its own
 * channel (`client_profiles`, no channel in the URL), and reads only that channel's database. The
 * steps are the API's, in its order: the person from the platform, the app's own channel and its
 * grant, the person's row in the channel (created at the first authorized request), the builder.
 *
 * Runs only when both are set, never against a shared, preview or production database:
 * - CHANNEL_TEST_PLATFORM_DATABASE_URL: a throwaway database with every migration applied (the
 *   platform: channels, grants, sources, people; also the Hypha channel's data).
 * - CHANNEL_TEST_SOURCE_DATABASE_URL: another throwaway database with the app schema, the second
 *   channel's data.
 */
vi.mock('server-only', () => ({}));
// The first import of the feature graph (chain and coherence modules) is slow under the test
// transform: done once in `beforeAll`, which gets the long timeout.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 300_000 });

const holder = vi.hoisted(() => ({
  platform: null as unknown,
  source: null as unknown,
  sourceChannelId: '' as string,
}));
// No channel, or the Hypha channel, is the platform database; the second channel is its own.
vi.mock('../../../data-access/connection', () => ({
  connectionFor: ({ channelId }: { channelId?: string }) =>
    channelId !== undefined && channelId === holder.sourceChannelId
      ? holder.source
      : holder.platform,
}));
// Space visibility is read from the chain; every test Space is public here.
vi.mock('../../../access/policy', () => ({
  isSharedRead: () => false,
  decideSpaceAccess: async () => ({ outcome: 'full' }),
  isSpaceChosen: () => true,
  filterSpacesForCaller: async (spaces: unknown[]) => ({
    visible: spaces,
    levels: new Map(),
    levelsUnreadable: false,
    publicUnreadable: false,
  }),
}));
vi.mock('../../../access/chain-reads', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../access/chain-reads')>()),
  readChainClock: async () => ({
    nowSeconds: 1,
    asOf: '2026-12-15T00:00:00.000Z',
    asOfBlock: null,
  }),
}));

const PLATFORM_URL = process.env.CHANNEL_TEST_PLATFORM_DATABASE_URL;
const SOURCE_ENV = 'CHANNEL_TEST_SOURCE_DATABASE_URL';
const SOURCE_URL = process.env[SOURCE_ENV];
const RUN = `${Date.now() % 1_000_000}`;
const SLUG = `v2-${RUN}`;
const SECOND_APP = `https://second-app-${RUN}.example/cimd.json`;
const HYPHA_APP = `https://hypha-app-${RUN}.example/cimd.json`;
const PERSON = `did:test:v2-person-${RUN}`;
const PERSON_ID = 8_000_000 + Number(RUN);
const HYPHA_SPACE = `hypha-only-${RUN}`;
const SECOND_SPACE = `second-only-${RUN}`;
/** One number, two different people: the author in each database. */
const AUTHOR_ID = 9_000_000 + Number(RUN);
const HYPHA_AUTHOR = `did:test:v2-hypha-author-${RUN}`;
const SECOND_AUTHOR = `did:test:v2-second-author-${RUN}`;
const NO_PROFILE = `did:test:v2-no-profile-${RUN}`;
const SPACE_ACTOR = `space:${AUTHOR_ID}`;

describe.skipIf(!PLATFORM_URL || !SOURCE_URL)(
  'v2 reads on two channels (databases)',
  () => {
    let platform: Pool;
    let source: Pool;
    let channelId: string;
    let hyphaChannelId: string;
    let steps: {
      resolveCaller: typeof import('../../../access/resolve-caller').resolveCaller;
      bindCallerToChannel: typeof import('../../../access/resolve-caller').bindCallerToChannel;
      resolveChannelAccess: typeof import('../../../control-plane/resolver').resolveChannelAccess;
    };
    let buildMeV2: typeof import('../me').buildMeV2;
    let buildSpaceV2: typeof import('../spaces').buildSpaceV2;
    let buildDocumentsListV2: typeof import('../documents').buildDocumentsListV2;

    const q = (text: string, values: unknown[] = []) =>
      platform.query(text, values);

    beforeAll(async () => {
      platform = new Pool({ connectionString: PLATFORM_URL });
      source = new Pool({ connectionString: SOURCE_URL });
      const tables = await import('@hypha-platform/storage-postgres');
      holder.platform = drizzle(platform, { schema: tables.schema });
      holder.source = drizzle(source, { schema: tables.schema });
      hyphaChannelId = tables.HYPHA_CHANNEL_ID;
      const callers = await import('../../../access/resolve-caller');
      const resolver = await import('../../../control-plane/resolver');
      steps = {
        resolveCaller: callers.resolveCaller,
        bindCallerToChannel: callers.bindCallerToChannel,
        resolveChannelAccess: resolver.resolveChannelAccess,
      };
      ({ buildMeV2 } = await import('../me'));
      ({ buildSpaceV2 } = await import('../spaces'));
      ({ buildDocumentsListV2 } = await import('../documents'));

      await q(
        `insert into people (id, sub, slug, name, surname, email, web3_address)
         values ($1, $2, $3, 'Vee', 'Two', $4, $5)`,
        [
          PERSON_ID,
          PERSON,
          `v2-person-${RUN}`,
          `email-sentinel-${RUN}@example.org`,
          `0x${PERSON_ID.toString(16).padStart(40, '0')}`,
        ],
      );
      await q(`insert into spaces (title, slug) values ($1, $1)`, [
        HYPHA_SPACE,
      ]);
      await source.query(`insert into spaces (title, slug) values ($1, $1)`, [
        SECOND_SPACE,
      ]);

      await q(
        `insert into people (id, sub, slug, name, surname, nickname, avatar_url, email, web3_address)
         values ($1, $2, $3, 'Hana', 'Hypha', null, null, $4, $5),
                ($6, $7, $8, null, null, 'Nick', 'https://img.example/n.png', $9, $10)`,
        [
          AUTHOR_ID,
          HYPHA_AUTHOR,
          `v2-hana-${RUN}`,
          `email-sentinel-h-${RUN}@example.org`,
          `0xaddress-sentinel-h-${RUN}`,
          AUTHOR_ID + 1_000_000,
          SECOND_AUTHOR,
          `v2-nick-${RUN}`,
          `email-sentinel-n-${RUN}@example.org`,
          `0xaddress-sentinel-n-${RUN}`,
        ],
      );
      // The channel's rows: the subject only.
      await source.query(
        `insert into people (id, sub) values ($1, $2), ($3, $4), ($5, $6)`,
        [
          AUTHOR_ID,
          SECOND_AUTHOR,
          AUTHOR_ID + 1,
          NO_PROFILE,
          AUTHOR_ID + 2,
          SPACE_ACTOR,
        ],
      );
      const propose = (db: Pool, space: string, creator: number, n: number) =>
        db.query(
          `insert into documents (creator_id, space_id, title, slug, state, created_at)
           select $1, id, 'Doc', $2, 'proposal', now() + $3 * interval '1 minute'
             from spaces where slug = $4`,
          [creator, `doc-${n}-${RUN}`, n, space],
        );
      await propose(platform, HYPHA_SPACE, AUTHOR_ID, 1);
      await propose(source, SECOND_SPACE, AUTHOR_ID, 1);
      await propose(source, SECOND_SPACE, AUTHOR_ID + 1, 2);
      await propose(source, SECOND_SPACE, AUTHOR_ID + 2, 3);

      channelId = (
        await q(
          `insert into channels (slug, display_name, status) values ($1, 'v2 test', 'active') returning id`,
          [SLUG],
        )
      ).rows[0].id;
      holder.sourceChannelId = channelId;
      await q(
        `insert into channel_sources (channel_id, source_type, environment, purpose, level, provider, status, secret_ref)
         values ($1, 'postgres', 'production', 'main', 'L1', 'neon', 'active', $2)`,
        [channelId, `env:${SOURCE_ENV}`],
      );
      await q(
        `insert into client_profiles (client_id, channel_id, kind, display_name, status) values
           ($1, $2, 'integrator', 'Second app', 'active'), ($3, $4, 'integrator', 'Hypha app', 'active')`,
        [SECOND_APP, channelId, HYPHA_APP, hyphaChannelId],
      );
      await q(
        `insert into channel_client_grants (channel_id, client_id, scope_ceiling, status) values
           ($1, $2, '{spaces:read,offline_access}', 'active'),
           ($3, $4, '{spaces:read,offline_access}', 'active')`,
        [channelId, SECOND_APP, hyphaChannelId, HYPHA_APP],
      );
    });

    afterAll(async () => {
      if (platform && channelId) {
        await q(
          `delete from channel_client_grants where client_id = any($1::text[])`,
          [[SECOND_APP, HYPHA_APP]],
        );
        await q(
          `delete from client_profiles where client_id = any($1::text[])`,
          [[SECOND_APP, HYPHA_APP]],
        );
        await q(`delete from channel_sources where channel_id = $1`, [
          channelId,
        ]);
        await q(`delete from channels where id = $1`, [channelId]);
      }
      for (const db of [platform, source])
        await db?.query(`delete from documents where slug like $1`, [
          `doc-%-${RUN}`,
        ]);
      await q(`delete from spaces where slug = $1`, [HYPHA_SPACE]);
      const people = [
        PERSON,
        HYPHA_AUTHOR,
        SECOND_AUTHOR,
        NO_PROFILE,
        SPACE_ACTOR,
      ];
      await q(`delete from people where sub = any($1::text[])`, [people]);
      await source?.query(`delete from spaces where slug = $1`, [SECOND_SPACE]);
      await source?.query(`delete from people where sub = any($1::text[])`, [
        people,
      ]);
      await platform?.end();
      await source?.end();
    });

    /** The API's steps for one request of `clientId`, then the builder. */
    async function as<T>(
      clientId: string,
      run: (
        caller: import('../../../access/caller').Caller,
        channelId: string,
      ) => Promise<T>,
    ) {
      const { resolveCaller, bindCallerToChannel, resolveChannelAccess } =
        steps;
      const resolved = await resolveCaller({
        kind: 'user',
        sub: PERSON,
        clientId,
        scopes: ['spaces:read'],
      });
      if (!resolved.ok) throw new Error('no platform person');
      const access = await resolveChannelAccess(
        {
          clientId,
          channelSlug: null,
          audienceChannels: [null],
          environment: 'production',
        },
        // The source is opened by the connection mock above.
        { prepare: async () => undefined },
      );
      if (!access.ok) throw new Error(`channel refused: ${access.code}`);
      const bound = await bindCallerToChannel(
        resolved.caller,
        access.channelId,
        { onMissing: 'create' },
      );
      if (!bound.ok) throw new Error('not bound');
      return {
        channelId: access.channelId,
        result: await run(bound.caller, access.channelId),
      };
    }

    it('each app is served on its own channel, without naming one', async () => {
      const second = await as(SECOND_APP, (c, ch) => buildMeV2({}, c, ch));
      const hypha = await as(HYPHA_APP, (c, ch) => buildMeV2({}, c, ch));
      expect(second.channelId).toBe(channelId);
      expect(hypha.channelId).toBe(hyphaChannelId);
      // The same person in both, from the central record; never the email.
      for (const { result } of [second, hypha]) {
        expect(result).toMatchObject({
          ok: true,
          body: { sub: PERSON, name: 'Vee', surname: 'Two' },
        });
        expect(JSON.stringify(result)).not.toContain('email-sentinel');
      }
    });

    it("the second app reads its channel's Space and never Hypha's, and the reverse", async () => {
      const read = (clientId: string, slug: string) =>
        as(clientId, (c, ch) => buildSpaceV2({ slug }, c, ch)).then(
          (r) => r.result,
        );
      expect(await read(SECOND_APP, SECOND_SPACE)).toMatchObject({
        ok: true,
        body: { slug: SECOND_SPACE },
      });
      expect(await read(SECOND_APP, HYPHA_SPACE)).toMatchObject({
        ok: false,
        status: 404,
        code: 'not_found',
      });
      expect(await read(HYPHA_APP, HYPHA_SPACE)).toMatchObject({
        ok: true,
        body: { slug: HYPHA_SPACE },
      });
      expect(await read(HYPHA_APP, SECOND_SPACE)).toMatchObject({
        ok: false,
        status: 404,
      });
    });

    const authors = async (clientId: string, spaceSlug: string) => {
      const { result } = await as(clientId, (c, ch) =>
        buildDocumentsListV2({ spaceSlug, direction: 'asc' }, c, ch),
      );
      if (!result.ok) throw new Error('not listed');
      expect(JSON.stringify(result)).not.toContain('sentinel');
      return result.body.data.map((item) => item.creator);
    };

    it("an author's names come from the central record, by subject and never by number", async () => {
      expect(await authors(SECOND_APP, SECOND_SPACE)).toEqual([
        {
          sub: SECOND_AUTHOR,
          displayName: 'Nick',
          name: null,
          surname: null,
          nickname: 'Nick',
          slug: `v2-nick-${RUN}`,
          avatarUrl: 'https://img.example/n.png',
          type: 'person',
        },
        // No central profile, and the row of a Space acting as a person.
        null,
        null,
      ]);
      expect(await authors(HYPHA_APP, HYPHA_SPACE)).toEqual([
        {
          sub: HYPHA_AUTHOR,
          displayName: 'Hana Hypha',
          name: 'Hana',
          surname: 'Hypha',
          nickname: null,
          slug: `v2-hana-${RUN}`,
          avatarUrl: null,
          type: 'person',
        },
      ]);
    });

    it('more than 100 subjects are all read', async () => {
      const { findPublicProfiles } = await import(
        '../../../data-access/people'
      );
      const subs = Array.from({ length: 250 }, (_, i) => `none-${RUN}-${i}`);
      subs[0] = HYPHA_AUTHOR;
      subs[249] = SECOND_AUTHOR;
      expect(
        (await findPublicProfiles(subs)).map((profile) => profile.sub),
      ).toEqual([HYPHA_AUTHOR, SECOND_AUTHOR]);
    });

    it("the person's row in the second channel is created at the first request, subject only", async () => {
      await as(SECOND_APP, (c, ch) => buildMeV2({}, c, ch));
      const rows = (
        await source.query(
          `select sub, name, email, web3_address from people where sub = $1`,
          [PERSON],
        )
      ).rows;
      expect(rows).toEqual([
        { sub: PERSON, name: null, email: null, web3_address: null },
      ]);
    });
  },
);
