import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';

/**
 * Migration 0108 and the control-plane reads on a real Postgres.
 *
 * Runs only when CONTROL_PLANE_TEST_DATABASE_URL is set: a throwaway database of its own, never
 * a shared, preview or production one, and never the one the authorization-server suite uses. It
 * drops and re-creates the four control-plane tables from the migrations it needs, so the
 * database is left with that reduced schema. It creates a bare `people` table only when the
 * database has none.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const TEST_DB_URL = process.env.CONTROL_PLANE_TEST_DATABASE_URL;
const MIGRATION = path.resolve(
  __dirname,
  '../../../../storage-postgres/migrations/0108_channels_client_registry.sql',
);
/** The source purpose column (#2781 PR 4): the `channel_sources` statements of migration 0116. */
const PURPOSE_MIGRATION = path.resolve(
  __dirname,
  '../../../../storage-postgres/migrations/0118_channel_source_purpose.sql',
);
/** The channel's on-chain vote setting (#2781 PR 4): the `channels` column of migration 0119. */
const VOTES_MIGRATION = path.resolve(
  __dirname,
  '../../../../storage-postgres/migrations/0119_channel_publish_votes_onchain.sql',
);
const PREFIX = `cp-${Date.now()}`;

describe.skipIf(!TEST_DB_URL)('control-plane tables (database)', () => {
  let pool: Pool;
  let tables: typeof import('@hypha-platform/storage-postgres');
  let reads: typeof import('../queries');
  let db: NodePgDatabase<
    typeof import('@hypha-platform/storage-postgres')['schema']
  >;

  const statements = readFileSync(MIGRATION, 'utf8')
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .filter(Boolean);
  const purposeStatements = readFileSync(PURPOSE_MIGRATION, 'utf8')
    .split('--> statement-breakpoint')
    .map((statement) => statement.replace(/^--.*$/gm, '').trim())
    .filter((statement) => statement.includes('"channel_sources"'));
  const votesStatements = readFileSync(VOTES_MIGRATION, 'utf8')
    .split('--> statement-breakpoint')
    .map((statement) => statement.replace(/^--.*$/gm, '').trim())
    .filter((statement) => statement.includes('"channels"'));
  const migrate = async () => {
    for (const statement of statements) await pool.query(statement);
    for (const statement of purposeStatements) await pool.query(statement);
    for (const statement of votesStatements) await pool.query(statement);
  };
  const count = async (table: string) =>
    Number(
      (await pool.query(`select count(*)::int as n from "${table}"`)).rows[0].n,
    );
  /** Runs a statement in a savepoint-free way and returns the Postgres error code, if any. */
  const errorCode = async (text: string, values: unknown[] = []) => {
    try {
      await pool.query(text, values);
      return null;
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  let otherChannelId: string;

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_DB_URL });
    tables = await import('@hypha-platform/storage-postgres');
    reads = await import('../queries');
    db = drizzle(pool, { schema: tables.schema });
    await pool.query(
      'create table if not exists "people" ("id" serial primary key)',
    );
    await pool.query(
      'drop table if exists "control_plane_audit", "channel_sources", "client_profiles", "channels" cascade',
    );
    await migrate();
    otherChannelId = (
      await pool.query(
        `insert into channels (slug, display_name) values ($1, 'Other') returning id`,
        [`${PREFIX}-other`],
      )
    ).rows[0].id;
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query(`delete from client_profiles where client_id like $1`, [
      `${PREFIX}%`,
    ]);
    await pool.query(
      `delete from channel_sources where channel_id in (select id from channels where slug like $1)`,
      [`${PREFIX}%`],
    );
    await pool.query(`delete from channels where slug like $1`, [`${PREFIX}%`]);
    await pool.end();
  });

  it('creates the four tables with RLS on', async () => {
    const { rows } = await pool.query(
      `select relname, relrowsecurity from pg_class
       where relname in ('channels', 'client_profiles', 'channel_sources', 'control_plane_audit')
       order by relname`,
    );
    expect(rows).toEqual([
      { relname: 'channel_sources', relrowsecurity: true },
      { relname: 'channels', relrowsecurity: true },
      { relname: 'client_profiles', relrowsecurity: true },
      { relname: 'control_plane_audit', relrowsecurity: true },
    ]);
  });

  it('writes the Hypha channel with its fixed id and its source', async () => {
    const channel = (
      await pool.query(
        `select id, slug, display_name, status, owner_person_id from channels where slug = 'hypha'`,
      )
    ).rows;
    expect(channel).toEqual([
      {
        id: tables.HYPHA_CHANNEL_ID,
        slug: 'hypha',
        display_name: 'Hypha',
        status: 'active',
        owner_person_id: null,
      },
    ]);
    const sources = (
      await pool.query(
        `select source_type, environment, level, provider, status, secret_ref
         from channel_sources where channel_id = $1`,
        [tables.HYPHA_CHANNEL_ID],
      )
    ).rows;
    expect(sources).toEqual([
      {
        source_type: 'postgres',
        environment: 'production',
        level: 'L0',
        provider: 'neon',
        status: 'active',
        secret_ref: 'env:DEFAULT_DB_URL',
      },
    ]);
  });

  it('re-running the migration changes nothing', async () => {
    const before = {
      channels: await count('channels'),
      sources: await count('channel_sources'),
    };
    await migrate();
    expect({
      channels: await count('channels'),
      sources: await count('channel_sources'),
    }).toEqual(before);
  });

  it('refuses values outside each closed list and pattern', async () => {
    const bad = [
      [
        `insert into channels (slug, display_name, status) values ($1, 'X', 'live')`,
        [`${PREFIX}-st`],
      ],
      [`insert into channels (slug, display_name) values ('Bad_Slug', 'X')`],
      [`insert into channels (slug, display_name) values ('-x', 'X')`],
      [
        `insert into channels (slug, display_name) values ($1, '  ')`,
        [`${PREFIX}-dn`],
      ],
      [
        `insert into client_profiles (client_id, channel_id, kind, display_name) values ($1, $2, 'robot', 'X')`,
        [`${PREFIX}-k`, otherChannelId],
      ],
      [
        `insert into client_profiles (client_id, channel_id, kind, display_name, status) values ($1, $2, 'mcp_host', 'X', 'on')`,
        [`${PREFIX}-s`, otherChannelId],
      ],
      [
        `insert into channel_sources (channel_id, source_type, level, provider, secret_ref) values ($1, 'mysql', 'L1', 'neon', 'env:X')`,
        [otherChannelId],
      ],
      [
        `insert into channel_sources (channel_id, source_type, level, provider, secret_ref) values ($1, 'postgres', 'L3', 'neon', 'env:X')`,
        [otherChannelId],
      ],
      [
        `insert into channel_sources (channel_id, source_type, level, provider, secret_ref) values ($1, 'postgres', 'L1', 'aws', 'env:X')`,
        [otherChannelId],
      ],
      [
        `insert into channel_sources (channel_id, source_type, level, provider, status, secret_ref) values ($1, 'postgres', 'L1', 'neon', 'gone', 'env:X')`,
        [otherChannelId],
      ],
      [
        `insert into channel_sources (channel_id, source_type, environment, level, provider, secret_ref) values ($1, 'postgres', 'Prod', 'L1', 'neon', 'env:X')`,
        [otherChannelId],
      ],
      [
        `insert into channel_sources (channel_id, source_type, level, provider, secret_ref) values ($1, 'postgres', 'L1', 'neon', 'postgres://user:pw@host/db')`,
        [otherChannelId],
      ],
      [
        `insert into channel_sources (channel_id, source_type, level, provider, secret_ref) values ($1, 'postgres', 'L1', 'neon', 'enc:abc://def')`,
        [otherChannelId],
      ],
      [
        `insert into control_plane_audit (actor, action) values ('test', 'client.delete')`,
      ],
      [
        `insert into control_plane_audit (actor, action) values (' ', 'client.create')`,
      ],
    ] as const;
    for (const [text, values] of bad) {
      expect(await errorCode(text, values ? [...values] : []), text).toBe(
        '23514',
      );
    }
  });

  it('requires a channel on every profile and keeps a channel that still has profiles', async () => {
    expect(
      await errorCode(
        `insert into client_profiles (client_id, kind, display_name) values ($1, 'mcp_host', 'X')`,
        [`${PREFIX}-nochannel`],
      ),
    ).toBe('23502');
    const doomed = (
      await pool.query(
        `insert into channels (slug, display_name) values ($1, 'Doomed') returning id`,
        [`${PREFIX}-doomed`],
      )
    ).rows[0].id;
    await pool.query(
      `insert into client_profiles (client_id, channel_id, kind, display_name) values ($1, $2, 'integrator', 'X')`,
      [`${PREFIX}-doomed-client`, doomed],
    );
    // Refused by ON DELETE RESTRICT: Postgres 18 reports 23001, earlier versions 23503.
    expect(['23001', '23503']).toContain(
      await errorCode(`delete from channels where id = $1`, [doomed]),
    );
  });

  it('allows one source per channel, type and environment', async () => {
    const channelId = (
      await pool.query(
        `insert into channels (slug, display_name) values ($1, 'Unique') returning id`,
        [`${PREFIX}-unique`],
      )
    ).rows[0].id;
    const insert = (environment: string) =>
      errorCode(
        `insert into channel_sources (channel_id, source_type, environment, level, provider, secret_ref)
         values ($1, 'postgres', $2, 'L1', 'neon', 'enc:k1.abc')`,
        [channelId, environment],
      );
    expect(await insert('staging')).toBeNull();
    expect(await insert('staging')).toBe('23505');
    expect(await insert('development')).toBeNull();
  });

  it('keeps the audit trail append-only', async () => {
    const id = (
      await pool.query(
        `insert into control_plane_audit (actor, action, client_id, detail)
         values ('test', 'client.create', $1, '{"kind":"integrator"}') returning id`,
        [`${PREFIX}-audit`],
      )
    ).rows[0].id;
    expect(
      await errorCode(
        `update control_plane_audit set actor = 'x' where id = $1`,
        [id],
      ),
    ).toBe('42501');
    expect(
      await errorCode(`delete from control_plane_audit where id = $1`, [id]),
    ).toBe('42501');
    expect(await errorCode(`truncate control_plane_audit`)).toBe('42501');
    expect(
      (
        await pool.query(
          `select actor from control_plane_audit where id = $1`,
          [id],
        )
      ).rows,
    ).toEqual([{ actor: 'test' }]);
  });

  describe('reads', () => {
    beforeAll(async () => {
      await pool.query(
        `insert into client_profiles (client_id, channel_id, kind, display_name, status)
         values ($1, $2, 'mcp_host', 'Host', 'active'), ($3, $4, 'white_label', 'Partner', 'active')`,
        [
          `${PREFIX}-hypha-host`,
          tables.HYPHA_CHANNEL_ID,
          `${PREFIX}-partner`,
          otherChannelId,
        ],
      );
      // The other channel's production source exists but is still provisioning; its staging
      // source is active. These reads set up their own sources and depend on no other test.
      await pool.query(
        `insert into channel_sources (channel_id, source_type, environment, level, provider, status, secret_ref)
         values ($1, 'postgres', 'production', 'L1', 'neon', 'provisioning', 'enc:k1.prod'),
                ($1, 'postgres', 'staging', 'L1', 'neon', 'active', 'enc:k1.staging')`,
        [otherChannelId],
      );
    });

    it('routes a Hypha client to the Hypha channel and its source', async () => {
      const route = await reads.findClientRoute(
        `${PREFIX}-hypha-host`,
        {},
        { db },
      );
      expect(route?.profile).toMatchObject({
        clientId: `${PREFIX}-hypha-host`,
        kind: 'mcp_host',
        status: 'active',
        channelId: tables.HYPHA_CHANNEL_ID,
        allowedOrigins: [],
      });
      expect(route?.channel).toMatchObject({
        id: tables.HYPHA_CHANNEL_ID,
        slug: 'hypha',
        status: 'active',
      });
      expect(route?.source).toMatchObject({
        channelId: tables.HYPHA_CHANNEL_ID,
        environment: 'production',
        status: 'active',
        secretRef: 'env:DEFAULT_DB_URL',
      });
    });

    it('returns no source when the channel has no active one in the environment', async () => {
      const route = await reads.findClientRoute(
        `${PREFIX}-partner`,
        {},
        { db },
      );
      expect(route?.channel).toMatchObject({
        id: otherChannelId,
        status: 'pending',
      });
      expect(route?.source).toBeNull();
    });

    it('picks the active source of the named environment, never another channel’s', async () => {
      const route = await reads.findClientRoute(
        `${PREFIX}-partner`,
        { environment: 'staging' },
        { db },
      );
      expect(route?.source).toMatchObject({
        channelId: otherChannelId,
        environment: 'staging',
        status: 'active',
      });
    });

    it('reads only the main source: an active source of another purpose is never the route', async () => {
      await pool.query(
        `insert into channel_sources (channel_id, source_type, environment, purpose, level, provider, status, secret_ref)
         values ($1, 'postgres', 'staging', 'matrix', 'L1', 'neon', 'active', 'enc:k1.matrix')`,
        [otherChannelId],
      );
      try {
        const route = await reads.findClientRoute(
          `${PREFIX}-partner`,
          { environment: 'staging' },
          { db },
        );
        expect(route?.source).toMatchObject({ purpose: 'main' });
      } finally {
        await pool.query(
          `delete from channel_sources where channel_id = $1 and purpose = 'matrix'`,
          [otherChannelId],
        );
      }
    });

    it('returns null for an unknown client', async () => {
      await expect(
        reads.findClientRoute(`${PREFIX}-nobody`, {}, { db }),
      ).resolves.toBeNull();
    });

    it('finds a channel by slug', async () => {
      await expect(
        reads.findChannelBySlug('hypha', { db }),
      ).resolves.toMatchObject({ id: tables.HYPHA_CHANNEL_ID });
      await expect(
        reads.findChannelBySlug(`${PREFIX}-none`, { db }),
      ).resolves.toBeNull();
    });
  });
});
