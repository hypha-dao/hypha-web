import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

/**
 * The space list across channels (#2785), on three real databases: an app of the receiving channel
 * lists its own spaces and those that Hypha and a second channel share. The access policy,
 * `connectionFor`, the index and the share query are REAL; only chain reads are stood in for, and
 * the pools use the node-postgres driver (Neon's needs a Neon host).
 *
 * Runs only when all are set, never against a shared, preview or production database. Each is a
 * throwaway database with every migration applied:
 * - CHANNEL_TEST_PLATFORM_DATABASE_URL: the platform, and the Hypha channel's data.
 * - CHANNEL_TEST_SOURCE_DATABASE_URL: the receiving channel's data.
 * - CHANNEL_TEST_SHARER_DATABASE_URL: the second sharing channel's data.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 300_000 });

const holder = vi.hoisted(() => ({
  platform: null as unknown,
  pools: null as null | import('../../../data-access').ChannelPools,
  opened: [] as string[],
}));
vi.mock('@hypha-platform/storage-postgres', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('@hypha-platform/storage-postgres')
  >();
  return {
    ...original,
    get db() {
      return holder.platform;
    },
  };
});
vi.mock('../../../data-access/sources/instance', () => ({
  getChannelPools: () => holder.pools,
}));

const MEMBER = '0xabc0000000000000000000000000000000000001';
const chain = vi.hoisted(() => ({
  levels: new Map<number, { discoverability: number; access: number }>(),
  members: new Map<number, number>(),
  governanceDown: false,
}));
vi.mock('../../../access/chain-reads', () => ({
  readChainClock: async () => ({ nowSeconds: 1, asOf: 'now', asOfBlock: 1 }),
  readSpaceVisibilityBatch: async (ids: number[]) =>
    new Map(
      ids
        .filter((id) => chain.levels.has(id))
        .map((id) => [id, chain.levels.get(id)]),
    ),
  readSpaceGovernanceBatch: async (ids: number[]) =>
    new Map(
      chain.governanceDown
        ? []
        : ids.map((id) => [
            id,
            {
              quorum: 1,
              unity: 2,
              votingPowerSource: 2,
              joinMethod: 0,
              exitMethod: 0,
              memberCount: chain.members.get(id) ?? 3,
            },
          ]),
    ),
  readAcceptedCountBatch: async (ids: number[]) =>
    new Map(ids.map((id) => [id, 4])),
  // The person belongs to every space on chain: the case that would leak.
  readMemberSpaceIds: async () => [...chain.levels.keys()],
  readDelegateSpaceIds: async () => [],
  readSpaceMembersBatch: async (ids: number[]) =>
    new Map(ids.map((id) => [id, { members: [MEMBER], executor: '0xe' }])),
  readDelegatorsBatch: async () => new Map(),
}));
// The app's own list reads its counts through the older helpers.
vi.mock('../../../space/shared/web3/fetch-space-details', () => ({
  fetchSpaceDetails: async ({ spaceIds }: { spaceIds: bigint[] }) =>
    spaceIds.map((spaceId) => ({ spaceId, members: [MEMBER], creator: '0x9' })),
}));
vi.mock('../../../space/client/web3/fetch/fetchSpaceProposalsIds', () => ({
  fetchSpaceProposalsIds: async ({ spaceIds }: { spaceIds: bigint[] }) =>
    spaceIds.map((spaceId) => ({ spaceId, accepted: [], rejected: [] })),
}));

const PLATFORM_URL = process.env.CHANNEL_TEST_PLATFORM_DATABASE_URL;
const RECEIVER_ENV = 'CHANNEL_TEST_SOURCE_DATABASE_URL';
const SHARER_ENV = 'CHANNEL_TEST_SHARER_DATABASE_URL';
const RUN = `${Date.now() % 1_000_000}`;
const APP = `https://list-app-${RUN}.example/cimd.json`;
const SUB = `did:test:list-${RUN}`;
/** The first of the numbers used in every database, for a different space in each. */
const SAME_ID = 8_700_000 + Number(RUN) * 100;
const WEB3 = 870_000_000 + Number(RUN) * 1_000;
/** The slugs of this run are told apart by their end. */
const slugOf = (name: string) => `${name}-${RUN}`;

type Query = import('../spaces-list').SpacesListQuery;
type Body = import('../spaces-list').SpacesListV2;
type Db = 'platform' | 'receiver' | 'sharer';
type SpaceRow = {
  name: string;
  title: string;
  web3: number;
  id?: number;
  parent?: number;
  flags?: string[];
  level?: [number, number];
};

describe.skipIf(
  !PLATFORM_URL || !process.env[RECEIVER_ENV] || !process.env[SHARER_ENV],
)('the space list across channels (databases)', () => {
  const pools = {} as Record<Db, Pool>;
  let hypha: string;
  let receiver: string;
  let sharer: string;
  /** After "hypha" by slug, so the order of the channels is known. */
  const SHARER_SLUG = `sharer-${RUN}`;
  const RECEIVER_SLUG = `receiver-${RUN}`;
  let m: {
    callers: typeof import('../../../access/resolve-caller');
    resolver: typeof import('../../../control-plane/resolver');
    list: typeof import('../spaces-list');
    single: typeof import('../spaces');
    shared: typeof import('../../../control-plane/shared-source');
    cache: typeof import('../../../access/viewer-access');
  };
  const q = (text: string, values: unknown[] = []) =>
    pools.platform.query(text, values);

  const SPACES: Record<Db, SpaceRow[]> = {
    // Two titles alike, so only the slug orders them. The person sees the hidden one as a member.
    receiver: [
      { name: 'own-b', title: 'Same', web3: 1, id: SAME_ID },
      { name: 'own-a', title: 'Same', web3: 2 },
      { name: 'own-z', title: 'Zebra', web3: 3 },
      { name: 'own-hidden', title: 'Own hidden', web3: 4, level: [3, 3] },
    ],
    platform: [
      { name: 'h-parent', title: 'Alpha', web3: 11, id: SAME_ID },
      { name: 'h-child', title: 'Bravo', web3: 12, parent: SAME_ID },
      { name: 'h-closed', title: 'charlie', web3: 13, level: [0, 2] },
      { name: 'h-network', title: 'Delta', web3: 14, level: [1, 0] },
      { name: 'h-empty', title: 'Echo', web3: 15 },
      { name: 'h-archived', title: 'Fox', web3: 16, flags: ['archived'] },
      { name: 'h-sandbox', title: 'Golf', web3: 17, flags: ['sandbox'] },
      { name: 'h-taken', title: 'Hotel', web3: 18 },
      { name: 'h-reindexed', title: 'India', web3: 19 },
      // The person is a member of it on chain, which gives nothing through another channel.
      { name: 'h-private', title: 'Juliet', web3: 20, level: [3, 3] },
    ],
    sharer: [
      { name: 's-one', title: 'Alpha', web3: 21, id: SAME_ID },
      { name: 's-two', title: 'Alpha', web3: 22 },
      { name: 's-unindexed', title: 'Beta', web3: 23 },
    ],
  };
  const LISTED_OWN = ['own-hidden', 'own-a', 'own-b', 'own-z'];
  const LISTED_HYPHA = ['h-parent', 'h-child', 'h-closed', 'h-empty'];
  const LISTED_SHARER = ['s-one', 's-two'];

  beforeAll(async () => {
    pools.platform = new Pool({ connectionString: PLATFORM_URL });
    pools.receiver = new Pool({ connectionString: process.env[RECEIVER_ENV] });
    pools.sharer = new Pool({ connectionString: process.env[SHARER_ENV] });
    const tables = await import('@hypha-platform/storage-postgres');
    holder.platform = drizzle(pools.platform, { schema: tables.schema });
    hypha = tables.HYPHA_CHANNEL_ID;
    m = {
      callers: await import('../../../access/resolve-caller'),
      resolver: await import('../../../control-plane/resolver'),
      list: await import('../spaces-list'),
      single: await import('../spaces'),
      shared: await import('../../../control-plane/shared-source'),
      cache: await import('../../../access/viewer-access'),
    };
    const data = await import('../../../data-access');
    const { createSecretStore } = await import('../../../secrets');
    const store = createSecretStore({ keyrings: {} });
    holder.pools = data.createChannelPools({
      readSecret: (ref) => store.resolve(ref, 'test'),
      adapters: {
        postgres: {
          open: (_source, secret) => {
            const pool = new Pool({ connectionString: secret, max: 2 });
            return {
              database: drizzle(pool, { schema: tables.schema }) as never,
              close: () => pool.end(),
            };
          },
        },
      },
      log: () => undefined,
    });

    await q(
      `insert into people (id, sub, name, web3_address) values ($1, $2, 'Vee', $3)`,
      [SAME_ID, SUB, MEMBER],
    );
    const channel = async (slug: string, env: string) => {
      const { rows } = await q(
        `insert into channels (slug, display_name, status) values ($1, $2, 'active') returning id`,
        [slug, `Name of ${slug}`],
      );
      await q(
        `insert into channel_sources (channel_id, source_type, environment, purpose, level, provider, status, secret_ref)
           values ($1, 'postgres', 'production', 'main', 'L1', 'neon', 'active', $2)`,
        [rows[0].id, `env:${env}`],
      );
      return rows[0].id as string;
    };
    receiver = await channel(RECEIVER_SLUG, RECEIVER_ENV);
    sharer = await channel(SHARER_SLUG, SHARER_ENV);
    await q(
      `insert into client_profiles (client_id, channel_id, kind, display_name, status)
         values ($1, $2, 'integrator', 'App', 'active')`,
      [APP, receiver],
    );
    await q(
      `insert into channel_client_grants (channel_id, client_id, scope_ceiling, status)
         values ($1, $2, '{spaces:read}', 'active')`,
      [receiver, APP],
    );

    const channelOf = { platform: hypha, receiver, sharer };
    for (const db of ['platform', 'receiver', 'sharer'] as const) {
      for (const [index, row] of SPACES[db].entries()) {
        await pools[db].query(
          `insert into spaces (id, title, slug, web3_space_id, parent_id, flags, chat_room_id,
                                 location_label, signal_workflow, pipeline_config)
             values ($1, $2, $3, $4, $5, $6, 'room-sentinel', 'Shared place',
                     '{"key":"workflow-sentinel"}', '{"key":"pipeline-sentinel"}')`,
          [
            row.id ?? SAME_ID + index + 1,
            row.title,
            slugOf(row.name),
            WEB3 + row.web3,
            row.parent ?? null,
            JSON.stringify(row.flags ?? []),
          ],
        );
        // Hypha's slugs are indexed by the trigger on `spaces`.
        if (db !== 'platform' && row.name !== 's-unindexed') {
          await q(
            `insert into space_slugs (slug, channel_id, state, web3_space_id) values ($1, $2, 'owned', $3)`,
            [slugOf(row.name), channelOf[db], WEB3 + row.web3],
          );
        }
      }
    }
    await q(
      `update space_slugs set web3_space_id = web3_space_id + 500 where slug = $1`,
      [slugOf('h-reindexed')],
    );
    // The receiving channel has this slug too, in its database only.
    await pools.receiver.query(
      `insert into spaces (title, slug, web3_space_id) values ('Taken', $1, $2)`,
      [slugOf('h-taken'), WEB3 + 5],
    );
    for (const from of [hypha, sharer]) {
      await q(
        `insert into channel_shares (channel_id, shared_with_channel_id, scope_ceiling)
           values ($1, $2, '{spaces:read}')`,
        [from, receiver],
      );
      await q(
        `insert into channel_inclusions (channel_id, included_channel_id) values ($1, $2)`,
        [receiver, from],
      );
    }
  });

  afterAll(async () => {
    await holder.pools?.closeAll();
    for (const id of [receiver, sharer].filter(Boolean)) {
      for (const statement of [
        `delete from channel_shares where channel_id = $1 or shared_with_channel_id = $1`,
        `delete from channel_inclusions where channel_id = $1 or included_channel_id = $1`,
        `delete from space_slugs where channel_id = $1`,
        `delete from channel_client_grants where channel_id = $1`,
        `delete from client_profiles where channel_id = $1`,
        `delete from channel_sources where channel_id = $1`,
        `delete from channels where id = $1`,
      ])
        await q(statement, [id]);
    }
    for (const pool of Object.values(pools)) {
      await pool.query(
        `delete from spaces where slug like $1 and parent_id is not null`,
        [`%-${RUN}`],
      );
      await pool.query(`delete from spaces where slug like $1`, [`%-${RUN}`]);
      await pool.query(`delete from people where sub = $1`, [SUB]);
      await pool.end();
    }
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    chain.levels.clear();
    chain.members.clear();
    chain.governanceDown = false;
    for (const row of Object.values(SPACES).flat()) {
      const [discoverability, access] = row.level ?? [0, 0];
      chain.levels.set(WEB3 + row.web3, { discoverability, access });
    }
    chain.members.set(WEB3 + 15, 0);
    m.cache.clearChainFactsCaches();
    holder.opened.length = 0;
    const prepare = m.shared.prepareSharedSource;
    vi.spyOn(m.shared, 'prepareSharedSource').mockImplementation(
      async (source) => {
        holder.opened.push(source.channelId);
        return prepare(source);
      },
    );
  });

  /** The API's steps for one request, then the list (or one space). */
  async function request<T>(
    spaceGrants: number[] | null,
    run: (
      caller: import('../../failure').V2Caller,
      channelId: string,
    ) => Promise<T>,
  ) {
    const resolved = await m.callers.resolveCaller({
      kind: 'user',
      sub: SUB,
      clientId: APP,
      scopes: ['spaces:read'],
      spaceGrants,
    });
    if (!resolved.ok) throw new Error('no platform person');
    const access = await m.resolver.resolveChannelAccess({
      clientId: APP,
      channelSlug: null,
      audienceChannels: [null],
      environment: 'production',
    });
    if (!access.ok) throw new Error(`channel refused: ${access.code}`);
    const bound = await m.callers.bindCallerToChannel(
      resolved.caller,
      access.channelId,
      { onMissing: 'create' },
    );
    if (!bound.ok) throw new Error('not bound');
    return run(bound.caller, access.channelId);
  }
  const list = (query: Query, grants: number[] | null = null) =>
    request(grants, (caller, channelId) =>
      m.list.buildSpacesListV2(query, caller, channelId),
    );
  async function page(query: Query, grants: number[] | null = null) {
    const result = await list(query, grants);
    if (!result.ok) throw new Error(`list failed: ${result.code}`);
    return result.body;
  }
  /** Every page, as an app walks them. */
  async function walk(query: Query, grants: number[] | null = null) {
    const pages: Body[] = [];
    let cursor: string | undefined;
    do {
      const body: Body = await page({ ...query, cursor }, grants);
      pages.push(body);
      cursor = body.pagination.nextCursor ?? undefined;
      if (pages.length > 100) throw new Error('the list never ends');
    } while (cursor);
    return pages;
  }
  const names = (body: Pick<Body, 'data'>) =>
    body.data
      .filter(({ slug }) => slug.endsWith(`-${RUN}`))
      .map(({ slug }) => slug.slice(0, -RUN.length - 1));
  const ALL: Query = { channels: 'all', parentOnly: false, pageSize: 100 };

  const setStatus = (table: string, status: string, from: string) =>
    q(
      `update ${table} set status = '${status}' where ${
        table === 'channel_shares'
          ? 'channel_id = $1 and shared_with_channel_id = $2'
          : 'included_channel_id = $1 and channel_id = $2'
      }`,
      [from, receiver],
    );
  async function without(
    changes: [table: string, from: string][],
    check: () => Promise<void>,
  ) {
    try {
      for (const [table, from] of changes)
        await setStatus(table, 'ended', from);
      await check();
    } finally {
      for (const [table, from] of changes)
        await setStatus(table, 'active', from);
    }
  }

  it('own spaces first, then each sharing channel by slug, by title and slug in each', async () => {
    const body = await page({ ...ALL, omitSandbox: true });
    expect(names(body).filter((name) => name !== 'h-archived')).toEqual([
      ...LISTED_OWN,
      ...LISTED_HYPHA,
      ...LISTED_SHARER,
    ]);
    expect(body.unavailableChannels).toEqual([]);
    expect(body.pagination).toEqual({ pageSize: 100, nextCursor: null });
  });

  it('names the channel of each item, and gives a shared one only its allowed fields', async () => {
    const body = await page({ ...ALL, include: 'visibility,governance' });
    const item = (name: string) =>
      body.data.find(({ slug }) => slug === slugOf(name))!;
    expect(item('own-b')).toMatchObject({
      id: SAME_ID,
      chosen: true,
      channel: { slug: RECEIVER_SLUG, name: `Name of ${RECEIVER_SLUG}` },
    });
    // The same number as the own space above, in another database.
    expect(item('h-parent')).toMatchObject({
      chosen: false,
      memberCount: 3,
      documentCount: 4,
      locationLabel: 'Shared place',
      visibility: { discoverability: 0, access: 0 },
      governance: { quorum: 1, unity: 2 },
      channel: { slug: 'hypha' },
    });
    // Listed, though not open: opening it is decided when it is read.
    expect(item('h-closed').visibility).toEqual({
      discoverability: 0,
      access: 2,
    });
    expect(item('s-one').channel).toEqual({
      slug: SHARER_SLUG,
      name: `Name of ${SHARER_SLUG}`,
    });
    const { SHARED_SPACE_FIELDS } = await import(
      '../../../features/space-facts'
    );
    const allowed = [
      ...SHARED_SPACE_FIELDS,
      'chosen',
      'channel',
      'visibility',
      'governance',
    ];
    for (const shared of body.data.filter(
      ({ channel }) => channel!.slug !== RECEIVER_SLUG,
    )) {
      for (const key of Object.keys(shared)) expect(allowed).toContain(key);
      expect(JSON.stringify(shared)).not.toMatch(/sentinel/);
    }
    // The settings of the boards and the pipeline leave with no space, own ones included.
    expect(JSON.stringify(body)).not.toMatch(/(room|workflow|pipeline)-sent/);
  });

  it('opening each listed space agrees with its access level', async () => {
    const open = (name: string) =>
      request(null, (caller, channelId) =>
        m.single.buildSpaceV2({ slug: slugOf(name) }, caller, channelId),
      );
    expect(await open('h-parent')).toMatchObject({ ok: true });
    expect(await open('s-two')).toMatchObject({
      ok: true,
      body: { channel: { slug: SHARER_SLUG } },
    });
    expect(await open('h-closed')).toMatchObject({ ok: false, status: 404 });
  });

  it.each([1, 2, 3, 4, 5, 8])(
    'walking pages of %i gives each space once, in the same order',
    async (pageSize) => {
      const whole = await page({ ...ALL, omitSandbox: true });
      const pages = await walk({ ...ALL, omitSandbox: true, pageSize });
      expect(pages.flatMap(({ data }) => data.map(({ slug }) => slug))).toEqual(
        whole.data.map(({ slug }) => slug),
      );
      for (const each of pages.slice(0, -1))
        expect(each.data).toHaveLength(pageSize);
    },
  );

  it('a page that own spaces fill opens no other source', async () => {
    const first = await page({ ...ALL, pageSize: 4 });
    expect(names(first)).toEqual(LISTED_OWN);
    expect(holder.opened).toEqual([]);
    const second = await page({
      ...ALL,
      pageSize: 4,
      cursor: first.pagination.nextCursor!,
    });
    expect(names(second)).toEqual(LISTED_HYPHA);
    expect(holder.opened).toEqual([hypha]);
  });

  it('without channels=all: own spaces only, paged the same way, no channel named', async () => {
    const pages = await walk({ parentOnly: false, pageSize: 2 });
    expect(pages.flatMap(names)).toEqual(LISTED_OWN);
    for (const body of pages) {
      expect(body).not.toHaveProperty('unavailableChannels');
      for (const item of body.data) expect(item).not.toHaveProperty('channel');
    }
    expect(holder.opened).toEqual([]);
  });

  it('one side alone shares nothing', async () => {
    for (const table of ['channel_shares', 'channel_inclusions']) {
      await without(
        [
          [table, hypha],
          [table, sharer],
        ],
        async () => {
          const body = await page(ALL);
          expect(names(body)).toEqual(LISTED_OWN);
          expect(body.unavailableChannels).toEqual([]);
        },
      );
    }
    expect(names(await page(ALL))).toContain('h-parent');
  });

  it('a share that ends between two pages: its spaces are gone, the rest follows', async () => {
    const first = await page({ ...ALL, omitSandbox: true, pageSize: 6 });
    expect(names(first).at(-1)).toBe('h-child');
    await without([['channel_shares', hypha]], async () => {
      const second = await page({
        ...ALL,
        omitSandbox: true,
        pageSize: 6,
        cursor: first.pagination.nextCursor!,
      });
      expect(names(second)).toEqual(LISTED_SHARER);
      expect(second.unavailableChannels).toEqual([]);
    });
  });

  it('a space that is hidden, unindexed, indexed as another or taken by the own channel is not listed', async () => {
    const listed = names(await page(ALL));
    for (const name of [
      'h-network',
      's-unindexed',
      'h-reindexed',
      'h-taken',
      'h-private',
    ])
      expect(listed).not.toContain(name);
  });

  it('the filters apply to every channel', async () => {
    const top = names(await page({ channels: 'all', pageSize: 100 }));
    expect(top).toContain('h-parent');
    expect(top).not.toContain('h-child');

    const active = names(
      await page({ ...ALL, omitArchived: true, omitSandbox: true }),
    );
    // No members on chain counts as archived.
    for (const name of ['h-empty', 'h-archived', 'h-sandbox'])
      expect(active).not.toContain(name);
    expect(active).toContain('h-closed');

    const slugs = [slugOf('own-a'), slugOf('s-one'), slugOf('h-network')];
    expect(names(await page({ ...ALL, slugs }))).toEqual(['own-a', 's-one']);
    expect(
      names(await page({ ...ALL, web3SpaceIds: [WEB3 + 3, WEB3 + 12] })),
    ).toEqual(['own-z', 'h-child']);
  });

  it('a chosen number never means the shared space with that number', async () => {
    const body = await page(ALL, [SAME_ID]);
    const chosen = body.data.filter((item) => item.chosen);
    expect(names({ data: chosen })).toEqual(['own-b']);
    // `chosen=true` narrows to them, and looks nowhere else.
    holder.opened.length = 0;
    const only = await page({ ...ALL, chosen: true }, [SAME_ID]);
    expect(names(only)).toEqual(['own-b']);
    expect(holder.opened).toEqual([]);
  });

  describe('a sharing channel that cannot be read', () => {
    const down = (channelId: string) => {
      const prepare = m.shared.prepareSharedSource;
      vi.spyOn(m.shared, 'prepareSharedSource').mockImplementation(
        async (source) => {
          if (source.channelId === channelId)
            throw new Error('connect host.example');
          return prepare(source);
        },
      );
    };

    it('its source: it is named, and nothing else changes', async () => {
      const before = await page(ALL);
      down(hypha);
      const body = await page(ALL);
      expect(body.unavailableChannels).toEqual([
        { slug: 'hypha', name: expect.any(String) },
      ]);
      expect(body.data).toEqual(
        before.data.filter(({ channel }) => channel!.slug !== 'hypha'),
      );
      const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
      expect(logged).not.toContain('host.example');
    });

    it('is named on the page that tried it, and the walk goes on', async () => {
      down(hypha);
      const pages = await walk({ ...ALL, pageSize: 4 });
      expect(pages.flatMap(names)).toEqual([...LISTED_OWN, ...LISTED_SHARER]);
      expect(
        pages.flatMap((body) =>
          body.unavailableChannels!.map(({ slug }) => slug),
        ),
      ).toEqual(['hypha']);
    });

    it('its levels', async () => {
      for (const { web3 } of SPACES.sharer) chain.levels.delete(WEB3 + web3);
      m.cache.clearChainFactsCaches();
      const body = await page(ALL);
      expect(body.unavailableChannels).toEqual([
        { slug: SHARER_SLUG, name: `Name of ${SHARER_SLUG}` },
      ]);
      expect(names(body)).toContain('h-parent');
      expect(names(body)).not.toContain('s-one');
    });

    it('its member counts, when the filter needs them', async () => {
      chain.governanceDown = true;
      const filtered = await page({ ...ALL, omitArchived: true });
      expect(filtered.unavailableChannels!.map(({ slug }) => slug)).toEqual([
        'hypha',
        SHARER_SLUG,
      ]);
      // Not needed: the spaces are listed without a count, never with 0.
      const plain = await page(ALL);
      expect(plain.unavailableChannels).toEqual([]);
      const item = plain.data.find(({ slug }) => slug === slugOf('s-one'))!;
      expect(item).not.toHaveProperty('memberCount');
    });
  });

  it("the app's own channel failing fails the list", async () => {
    for (const { web3 } of SPACES.receiver) chain.levels.delete(WEB3 + web3);
    chain.levels.delete(WEB3 + 5);
    m.cache.clearChainFactsCaches();
    expect(await list(ALL)).toMatchObject({
      ok: false,
      code: 'access_check_failed',
    });
  });

  it('refuses a cursor of another list, a page number and another value of channels', async () => {
    const { pagination } = await page({ ...ALL, pageSize: 1 });
    const cursor = pagination.nextCursor!;
    for (const query of [
      { ...ALL, cursor, omitSandbox: true },
      { parentOnly: false, cursor },
      { ...ALL, cursor: 'nonsense' },
      { ...ALL, page: 2 },
      { ...ALL, channels: 'hypha' },
    ])
      expect(await list(query)).toMatchObject({ ok: false, status: 400 });
    // The page size may change on the way.
    expect(names(await page({ ...ALL, pageSize: 2, cursor }))).toEqual([
      'own-a',
      'own-b',
    ]);
  });

  it('nothing is written in a sharing database', async () => {
    const counts = async (db: Db) =>
      (
        await pools[db].query(
          `select tablename, (xpath('/row/c/text()', query_to_xml(
                format('select count(*) as c from public.%I', tablename), false, true, '')))[1]::text as c
               from pg_tables where schemaname = 'public' order by 1`,
        )
      ).rows;
    await page(ALL);
    const before = [await counts('platform'), await counts('sharer')];
    await walk({ ...ALL, pageSize: 2 });
    expect([await counts('platform'), await counts('sharer')]).toEqual(before);
  });
});
