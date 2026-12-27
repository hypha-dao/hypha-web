import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

/**
 * Old `coh-` slugs and new `signal_` ids side by side (K157), through the features the MCP tools
 * call: create, read, list, discussion, update and upvote, all by slug, in one channel database.
 *
 * Runs only when CHANNEL_TEST_SOURCE_DATABASE_URL is set: a throwaway database with the app
 * schema, never a shared, preview or production one.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 30_000, hookTimeout: 300_000 });

const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('../../data-access/connection', () => ({
  connectionFor: () => holder.db,
}));
// Space visibility is read from the chain; every test Space is public here.
vi.mock('../../access/viewer-access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../access/viewer-access')>()),
  getSpaceLevels: async (ids: number[]) =>
    new Map(ids.map((id) => [id, { discoverability: 0, access: 0 }])),
}));
// Space rights are read from the chain; not what is under test.
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: async () => ({ ok: true }),
}));

const URL = process.env.CHANNEL_TEST_SOURCE_DATABASE_URL;
const RUN = Date.now() % 1_000_000;
const CHANNEL_ID = '22222222-2222-4222-8222-222222222222';
const CLIENT = 'https://client.example/meta.json';
const PERSON_ID = 5_000_000 + RUN;
const SPACE = `k157-${RUN}`;
const OLD = `coh-${(RUN + 0x10000000).toString(16).slice(-8)}`;
const NEW_SLUG = /^signal_[0-7][0-9a-hjkmnp-tv-z]{25}$/;

describe.skipIf(!URL)('old and new signal ids (database)', () => {
  let pool: Pool;
  let spaceId: number;
  let created = '';

  beforeAll(async () => {
    pool = new Pool({ connectionString: URL });
    const { schema } = await import('@hypha-platform/storage-postgres');
    holder.db = drizzle(pool, { schema });
    await pool.query(
      `insert into people (id, sub, slug, web3_address) values ($1, $2, $3, $4)`,
      [
        PERSON_ID,
        `did:test:k157-${RUN}`,
        `k157-${RUN}`,
        `0x${RUN.toString(16).padStart(40, '0')}`,
      ],
    );
    spaceId = (
      await pool.query(
        `insert into spaces (title, slug, web3_space_id) values ($1, $1, $2) returning id`,
        [SPACE, 900_000 + RUN],
      )
    ).rows[0].id;
    await pool.query(
      `insert into coherences (title, description, type, origin_kind, creator_id, space_id, slug)
       values ('Old signal', 'Text', 'Need', 'app', $1, $2, $3)`,
      [PERSON_ID, spaceId, OLD],
    );
    // The first load of the feature modules takes many seconds under vitest: not part of a test.
    await import('../create-signal');
  });

  afterAll(async () => {
    await pool?.query(
      `delete from coherence_upvotes where coherence_id in (select id from coherences where space_id = $1)`,
      [spaceId],
    );
    await pool?.query(`delete from coherences where space_id = $1`, [spaceId]);
    await pool?.query(`delete from spaces where id = $1`, [spaceId]);
    await pool?.query(`delete from people where id = $1`, [PERSON_ID]);
    await pool?.end();
  });

  const ctx = async () => {
    const { mcpClientOrigin } = await import('../../origin');
    return {
      actor: {
        kind: 'user' as const,
        person: { id: PERSON_ID, sub: `did:test:k157-${RUN}` },
        address: `0x${RUN.toString(16).padStart(40, '0')}` as `0x${string}`,
        via: {
          clientId: CLIENT,
          scopes: ['signals:read', 'signals:write'],
          spaceGrants: null,
          clientName: null,
        },
      },
      channelId: CHANNEL_ID,
      origin: mcpClientOrigin({ clientId: CLIENT, clientName: null }),
    } as never;
  };
  const rateLimiter = { take: async () => ({ ok: true as const }) };

  it('a new signal gets the new id', async () => {
    const { createSignal } = await import('../create-signal');
    const r = await createSignal(
      {
        spaceSlug: SPACE,
        type: 'Need',
        title: 'New signal',
        description: 'Text',
      },
      await ctx(),
      { rateLimiter },
    );
    expect(r).toMatchObject({ ok: true });
    created = (r as { data: { slug: string } }).data.slug;
    expect(created).toMatch(NEW_SLUG);
  });

  it('both are read by slug', async () => {
    const { getSignal } = await import('../get-signal');
    for (const slug of [OLD, created])
      expect(
        await getSignal({ spaceSlug: SPACE, signalSlug: slug }, await ctx()),
      ).toMatchObject({ ok: true, data: { slug } });
  });

  it('both are listed', async () => {
    const { listSignals } = await import('../list-signals');
    const r = await listSignals(
      { spaceSlug: SPACE, paging: { offset: 0, limit: 20 } } as never,
      await ctx(),
    );
    expect(r.ok).toBe(true);
    const slugs = (r as { data: { items: { slug: string }[] } }).data.items.map(
      (item) => item.slug,
    );
    expect(slugs).toEqual(expect.arrayContaining([OLD, created]));
  });

  it('both have a discussion read (no room yet)', async () => {
    const { getSignalDiscussion } = await import('../get-signal-discussion');
    for (const slug of [OLD, created])
      expect(
        await getSignalDiscussion(
          { spaceSlug: SPACE, signalSlug: slug, pageSize: 20 },
          await ctx(),
          { environment: null },
        ),
      ).toMatchObject({
        ok: true,
        data: { signalSlug: slug, hasDiscussion: false },
      });
  });

  it('both are updated by slug', async () => {
    const { updateSignal } = await import('../update-signal');
    for (const slug of [OLD, created])
      expect(
        await updateSignal(
          {
            spaceSlug: SPACE,
            signalSlug: slug,
            title: `Changed ${slug.length}`,
          },
          await ctx(),
          { rateLimiter },
        ),
      ).toMatchObject({ ok: true });
  });

  it('both are upvoted in one call', async () => {
    const { voteSignals } = await import('../vote-signals');
    const mirror = vi.fn();
    const r = await voteSignals(
      {
        spaceSlug: SPACE,
        votes: [
          { signalSlug: OLD, vote: 'up', share: 10 },
          { signalSlug: created, vote: 'up', share: 10 },
        ],
      },
      await ctx(),
      {
        rateLimiter,
        mirror,
        readVotingPower: async () => ({
          votingPower: 1000n,
          votingPowerSource: 1,
          tokenDecimals: 18,
        }),
      },
    );
    expect(r).toMatchObject({ ok: true });
    const items = (
      r as { data: { items: { signalSlug: string; vote: unknown }[] } }
    ).data.items;
    expect(items.map((item) => [item.signalSlug, item.vote])).toEqual([
      [OLD, 'up'],
      [created, 'up'],
    ]);
  });
});
