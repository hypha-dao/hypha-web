import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

/**
 * The request resolver of #2781 PR 4 on real databases: the platform tables (channels, grants,
 * sources, resource rows) and a second channel whose data lives in its own throwaway database.
 *
 * Runs only when both are set, never against a shared, preview or production database:
 * - CHANNEL_TEST_PLATFORM_DATABASE_URL: a throwaway database with every migration applied; this
 *   test adds a channel `pr4-<n>` and its rows. Not the database of
 *   `control-plane.db.integration.test.ts`, which re-creates the control-plane tables while the
 *   files run in parallel.
 * - CHANNEL_TEST_SOURCE_DATABASE_URL: another throwaway database with the app schema, the second
 *   channel's source; this test adds one Space to it.
 * Neon's driver needs a Neon host, so the second source is opened with the node-postgres driver
 * through the same adapter port (`SourceAdapter`); the Neon pooled host is unit-tested.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const holder = vi.hoisted(() => ({
  pools: null as null | import('../../data-access').ChannelPools,
}));
vi.mock('../../data-access/sources/instance', () => ({
  getChannelPools: () => holder.pools,
}));

const PLATFORM_URL = process.env.CHANNEL_TEST_PLATFORM_DATABASE_URL;
const SOURCE_ENV = 'CHANNEL_TEST_SOURCE_DATABASE_URL';
const SOURCE_URL = process.env[SOURCE_ENV];
const RUN = `${Date.now() % 1_000_000}`;
const SLUG = `pr4-${RUN}`;
const AMS_APP = `https://ams-app-${RUN}.example/cimd.json`;
const HYPHA_APP = `https://hypha-app-${RUN}.example/cimd.json`;

describe.skipIf(!PLATFORM_URL || !SOURCE_URL)(
  'the request resolver (databases)',
  () => {
    let platform: Pool;
    let source: Pool;
    let channelId: string;
    let spaceId: number;
    let reads: typeof import('../resolver');
    let channelSource: typeof import('../channel-source');
    let data: typeof import('../../data-access');
    let tables: typeof import('@hypha-platform/storage-postgres');
    const opened: Pool[] = [];
    const db = () => ({ db: drizzle(platform) as never });

    const q = (text: string, values: unknown[] = []) =>
      platform.query(text, values);
    const read = (input: Parameters<typeof reads.readChannelAccess>[0]) =>
      reads.readChannelAccess(input, db());
    const resolve = (
      input: Omit<Parameters<typeof reads.readChannelAccess>[0], 'environment'>,
    ) =>
      reads.resolveChannelAccess(
        { ...input, environment: 'production' },
        { read },
      );

    beforeAll(async () => {
      platform = new Pool({ connectionString: PLATFORM_URL });
      source = new Pool({ connectionString: SOURCE_URL });
      tables = await import('@hypha-platform/storage-postgres');
      reads = await import('../resolver');
      channelSource = await import('../channel-source');
      data = await import('../../data-access');
      const { createSecretStore } = await import('../../secrets');
      const store = createSecretStore({ keyrings: {} });
      holder.pools = data.createChannelPools({
        readSecret: (ref) => store.resolve(ref, 'test'),
        adapters: {
          postgres: {
            open: (_s, secret) => {
              const pool = new Pool({ connectionString: secret, max: 2 });
              opened.push(pool);
              return {
                database: drizzle(pool, { schema: tables.schema }) as never,
                close: () => pool.end(),
              };
            },
          },
        },
        log: () => undefined,
      });

      // The second channel's own data: one Space only it has.
      spaceId = (
        await source.query(
          `insert into spaces (title, slug) values ($1, $2) returning id`,
          [`Amsterdam only ${RUN}`, `ams-only-${RUN}`],
        )
      ).rows[0].id;

      channelId = (
        await q(
          `insert into channels (slug, display_name, status) values ($1, 'PR4 test', 'active') returning id`,
          [SLUG],
        )
      ).rows[0].id;
      await q(
        `insert into channel_sources (channel_id, source_type, environment, purpose, level, provider, status, secret_ref)
         values ($1, 'postgres', 'production', 'main', 'L1', 'neon', 'active', $2)`,
        [channelId, `env:${SOURCE_ENV}`],
      );
      await q(
        `insert into client_profiles (client_id, channel_id, kind, display_name, status) values
           ($1, $2, 'mcp_host', 'Ams app', 'active'), ($3, $4, 'mcp_host', 'Hypha app', 'active')`,
        [AMS_APP, channelId, HYPHA_APP, tables.HYPHA_CHANNEL_ID],
      );
      await q(
        `insert into channel_client_grants (channel_id, client_id, scope_ceiling, status) values
           ($1, $2, '{spaces:read,offline_access}', 'active'),
           ($3, $4, '{spaces:read,offline_access,signals:write}', 'active')`,
        [channelId, AMS_APP, tables.HYPHA_CHANNEL_ID, HYPHA_APP],
      );
    });

    afterAll(async () => {
      await holder.pools?.closeAll();
      if (platform && channelId) {
        await q(`delete from channel_client_grants where channel_id = $1`, [
          channelId,
        ]);
        await q(
          `delete from channel_client_grants where client_id = any($1::text[])`,
          [[AMS_APP, HYPHA_APP]],
        );
        await q(
          `delete from client_profiles where client_id = any($1::text[])`,
          [[AMS_APP, HYPHA_APP]],
        );
        await q(`delete from channel_sources where channel_id = $1`, [
          channelId,
        ]);
        await q(`delete from channels where id = $1`, [channelId]);
      }
      await source?.query(`delete from spaces where id = $1`, [spaceId]);
      await platform?.end();
      await source?.end();
    });

    describe('findServedChannel (before any token)', () => {
      const served = (slug: string) =>
        reads.findServedChannel({ slug, environment: 'production' }, db());

      it("serves Hypha and an active channel with an active main source (the resource row is the authorization server's to answer)", async () => {
        expect(await served('hypha')).toMatchObject({ slug: 'hypha' });
        expect(await served(SLUG)).toEqual({ id: channelId, slug: SLUG });
      });

      it('a suspended or pending channel, an unknown slug and another environment are not served', async () => {
        for (const status of ['suspended', 'pending']) {
          await q(`update channels set status = $2 where id = $1`, [
            channelId,
            status,
          ]);
          expect(await served(SLUG)).toBeNull();
        }
        await q(`update channels set status = 'active' where id = $1`, [
          channelId,
        ]);
        expect(await served('no-such-channel')).toBeNull();
        expect(
          await reads.findServedChannel(
            { slug: SLUG, environment: 'staging' },
            db(),
          ),
        ).toBeNull();
      });

      it('only the main source serves: a channel whose only source is another purpose is not served', async () => {
        await q(
          `update channel_sources set purpose = 'matrix' where channel_id = $1`,
          [channelId],
        );
        expect(await served(SLUG)).toBeNull();
        await q(
          `update channel_sources set purpose = 'main' where channel_id = $1`,
          [channelId],
        );
        expect(await served(SLUG)).not.toBeNull();
      });

      it('a source the request path cannot read (an ops-tier secret) is not served, as ops and reconcile agree', async () => {
        const secretId = (
          await q(
            `insert into control_plane_secrets (id, tier, key_id, payload) values (gen_random_uuid(), 'ops', 'o1', 'v1.a.b.c') returning id`,
          )
        ).rows[0].id;
        await q(
          `update channel_sources set secret_ref = $2 where channel_id = $1`,
          [channelId, `enc:${secretId}`],
        );
        expect(await served(SLUG)).toBeNull();
        expect(
          await resolve({
            clientId: AMS_APP,
            channelSlug: SLUG,
            audienceChannels: [SLUG],
          }),
        ).toEqual({ ok: false, code: 'source_unavailable' });
        await q(
          `update channel_sources set secret_ref = $2 where channel_id = $1`,
          [channelId, `env:${SOURCE_ENV}`],
        );
        await q(`delete from control_plane_secrets where id = $1`, [secretId]);
        expect(await served(SLUG)).not.toBeNull();
      });
    });

    describe('resolveChannelAccess (on every request)', () => {
      it('reads the channel setting for the on-chain vote record: on by default, off after an opt-out', async () => {
        const read = () =>
          resolve({
            clientId: AMS_APP,
            channelSlug: SLUG,
            audienceChannels: [SLUG],
          });
        expect(await read()).toMatchObject({
          ok: true,
          publishVotesOnChain: true,
        });
        await q(
          `update channels set publish_votes_onchain = false where id = $1`,
          [channelId],
        );
        try {
          expect(await read()).toMatchObject({
            ok: true,
            publishVotesOnChain: false,
          });
        } finally {
          await q(
            `update channels set publish_votes_onchain = true where id = $1`,
            [channelId],
          );
        }
      });

      it("the second channel's own client reaches that channel's data, and only it", async () => {
        const access = await resolve({
          clientId: AMS_APP,
          channelSlug: SLUG,
          audienceChannels: [SLUG],
        });
        expect(access).toEqual({
          ok: true,
          channelId,
          slug: SLUG,
          ceiling: ['spaces:read', 'offline_access'],
          publishVotesOnChain: true,
        });
        // The one resolver now gives that channel's own database.
        const conn = data.connectionFor({
          actor: { kind: 'service', name: 'test' },
          channelId,
        });
        const rows = await conn
          .select({ id: tables.spaces.id, title: tables.spaces.title })
          .from(tables.spaces)
          .where((await import('drizzle-orm')).eq(tables.spaces.id, spaceId));
        expect(rows).toEqual([{ id: spaceId, title: `Amsterdam only ${RUN}` }]);
        expect(opened).toHaveLength(1);
      });

      it('a client without a grant on the channel is refused (grant_missing), both ways', async () => {
        expect(
          await resolve({
            clientId: HYPHA_APP,
            channelSlug: SLUG,
            audienceChannels: [SLUG],
          }),
        ).toEqual({ ok: false, code: 'grant_missing' });
        expect(
          await resolve({
            clientId: AMS_APP,
            channelSlug: 'hypha',
            audienceChannels: ['hypha'],
          }),
        ).toEqual({ ok: false, code: 'grant_missing' });
      });

      it('a grant suspended or revoked is refused at the next request (no cache), and back when reactivated', async () => {
        const once = () =>
          resolve({
            clientId: AMS_APP,
            channelSlug: SLUG,
            audienceChannels: [SLUG],
          });
        expect(await once()).toMatchObject({ ok: true });
        for (const status of ['suspended', 'revoked', 'pending']) {
          await q(
            `update channel_client_grants set status = $3 where channel_id = $1 and client_id = $2`,
            [channelId, AMS_APP, status],
          );
          expect(await once()).toEqual({ ok: false, code: 'grant_inactive' });
        }
        await q(
          `update channel_client_grants set status = 'active' where channel_id = $1 and client_id = $2`,
          [channelId, AMS_APP],
        );
        expect(await once()).toMatchObject({ ok: true });
      });

      it('a channel that is not active is refused, a pending one too (channel_inactive)', async () => {
        for (const status of ['pending', 'suspended', 'revoked']) {
          await q(`update channels set status = $2 where id = $1`, [
            channelId,
            status,
          ]);
          expect(
            await resolve({
              clientId: AMS_APP,
              channelSlug: SLUG,
              audienceChannels: [SLUG],
            }),
          ).toEqual({ ok: false, code: 'channel_inactive' });
        }
        await q(`update channels set status = 'active' where id = $1`, [
          channelId,
        ]);
        expect(
          await resolve({
            clientId: AMS_APP,
            channelSlug: 'no-such-channel',
            audienceChannels: ['no-such-channel'],
          }),
        ).toEqual({ ok: false, code: 'channel_inactive' });
      });

      it('no active main source, or one whose secret cannot be read, is source_unavailable', async () => {
        await q(
          `update channel_sources set status = 'suspended' where channel_id = $1`,
          [channelId],
        );
        expect(
          await resolve({
            clientId: AMS_APP,
            channelSlug: SLUG,
            audienceChannels: [SLUG],
          }),
        ).toEqual({ ok: false, code: 'source_unavailable' });
        await q(
          `update channel_sources set status = 'active', secret_ref = 'env:PR4_MISSING_DB_URL' where channel_id = $1`,
          [channelId],
        );
        const warn = vi
          .spyOn(console, 'warn')
          .mockImplementation(() => undefined);
        expect(
          await resolve({
            clientId: AMS_APP,
            channelSlug: SLUG,
            audienceChannels: [SLUG],
          }),
        ).toEqual({ ok: false, code: 'source_unavailable' });
        warn.mockRestore();
        await q(
          `update channel_sources set secret_ref = $2 where channel_id = $1`,
          [channelId, `env:${SOURCE_ENV}`],
        );
      });

      it("a surface with no channel (the API) is on the client's own channel; resources of two channels are refused", async () => {
        expect(
          await resolve({
            clientId: AMS_APP,
            channelSlug: null,
            audienceChannels: [null],
          }),
        ).toMatchObject({ ok: true, channelId });
        expect(
          await resolve({
            clientId: AMS_APP,
            channelSlug: SLUG,
            audienceChannels: [SLUG, 'hypha'],
          }),
        ).toEqual({ ok: false, code: 'mixed_channels' });
        expect(
          await resolve({
            clientId: HYPHA_APP,
            channelSlug: 'hypha',
            audienceChannels: ['hypha', null],
          }),
        ).toMatchObject({ ok: true });
      });

      it('Hypha requests are unchanged: the app database, no pool opened', async () => {
        const before = opened.length;
        const access = await resolve({
          clientId: HYPHA_APP,
          channelSlug: 'hypha',
          audienceChannels: ['hypha'],
        });
        expect(access).toEqual({
          ok: true,
          channelId: tables.HYPHA_CHANNEL_ID,
          slug: 'hypha',
          ceiling: ['spaces:read', 'offline_access', 'signals:write'],
          publishVotesOnChain: true,
        });
        expect(opened.length).toBe(before);
        expect(
          data.connectionFor({
            actor: { kind: 'service', name: 'test' },
            channelId: tables.HYPHA_CHANNEL_ID,
          }),
        ).toBe(tables.db);
      });
    });

    describe("Space ids are checked against the channel's own source", () => {
      const find = (id: string) =>
        channelSource.findChannelMainSource(id, 'production', db());

      it("a Space of the channel's source exists there; an id it does not have is refused", async () => {
        expect(
          await channelSource.spacesExistInChannel(channelId, [spaceId], {
            find,
          }),
        ).toBe(true);
        expect(
          await channelSource.spacesExistInChannel(
            channelId,
            [spaceId, 2_000_000_000],
            { find },
          ),
        ).toBe(false);
      });

      it('a channel whose source cannot be reached is unavailable, not a missing Space', async () => {
        await q(`update channels set status = 'suspended' where id = $1`, [
          channelId,
        ]);
        const warn = vi
          .spyOn(console, 'warn')
          .mockImplementation(() => undefined);
        await expect(
          channelSource.spacesExistInChannel(channelId, [spaceId], {
            find,
          }),
        ).rejects.toBeInstanceOf(channelSource.SpaceCheckUnavailableError);
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
        await q(`update channels set status = 'active' where id = $1`, [
          channelId,
        ]);
      });
    });
  },
);
