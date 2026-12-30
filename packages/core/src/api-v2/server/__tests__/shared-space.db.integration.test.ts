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
 * One Space shared from another channel (#2785), on two real databases: the Hypha channel shares, a
 * second channel includes, and an app of the second reads through the v2 builders. The access
 * policy, `connectionFor`, the index and the share query are REAL; only chain reads are stood in
 * for, and the pools use the node-postgres driver (Neon's needs a Neon host).
 *
 * Runs only when both are set, never against a shared, preview or production database:
 * - CHANNEL_TEST_PLATFORM_DATABASE_URL: a throwaway database with every migration applied (the
 *   platform, and the Hypha channel's data).
 * - CHANNEL_TEST_SOURCE_DATABASE_URL: another one, the second channel's data.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 300_000 });

const holder = vi.hoisted(() => ({
  platform: null as unknown,
  pools: null as null | import('../../../data-access').ChannelPools,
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

/** The person belongs to every Space on chain: the case that would leak. */
const MEMBER = '0xabc0000000000000000000000000000000000001';
const chain = vi.hoisted(() => ({
  levels: new Map<number, { discoverability: number; access: number }>(),
}));
vi.mock('../../../access/chain-reads', () => ({
  readChainClock: async () => ({ nowSeconds: 1, asOf: 'now', asOfBlock: 1 }),
  readSpaceVisibilityBatch: async (ids: number[]) =>
    new Map(
      ids
        .filter((id) => chain.levels.has(id))
        .map((id) => [id, chain.levels.get(id)]),
    ),
  readSpaceGovernanceBatch: async () => new Map(),
  readProposalOutcomeIds: async () => ({
    accepted: new Set(),
    rejected: new Set(),
    withdrawn: new Set(),
  }),
  readProposalCoreBatch: async (ids: number[]) =>
    new Map(
      ids.map((id) => [
        id,
        { executed: false, expired: false, startTime: 0n, endTime: 9n },
      ]),
    ),
  readIsProposalWithdrawn: async () => false,
  readProposalVoters: async () => ({ yesVoters: [MEMBER], noVoters: [] }),
  readSpaceRoster: async () => ({ members: [], delegates: [] }),
  readMemberSpaceIds: async () => [...chain.levels.keys()],
  readDelegateSpaceIds: async () => [],
  readSpaceMembersBatch: async (ids: number[]) =>
    new Map(ids.map((id) => [id, { members: [MEMBER], executor: '0xe' }])),
  readDelegatorsBatch: async () => new Map(),
  readMemberAndDelegate: async () => ({ isMember: true, isDelegate: false }),
}));
vi.mock('../../../space/server/is-on-chain-member-or-delegate', () => ({
  isOnChainMemberOrDelegate: async () => true,
}));
vi.mock('../../../coherence/server/web3/get-member-voting-power', () => ({
  getMemberVotingPower: async () => ({
    votingPower: 1n,
    tokenDecimals: 0,
    votingPowerSource: 2,
  }),
}));

const PLATFORM_URL = process.env.CHANNEL_TEST_PLATFORM_DATABASE_URL;
const SOURCE_ENV = 'CHANNEL_TEST_SOURCE_DATABASE_URL';
const SOURCE_URL = process.env[SOURCE_ENV];
const RUN = `${Date.now() % 1_000_000}`;
const APP = `https://second-app-${RUN}.example/cimd.json`;
const HYPHA_APP = `https://hypha-app-${RUN}.example/cimd.json`;
const SUB = `did:test:shared-${RUN}`;
/** One number, used for a different thing in each database. */
const SAME_ID = 8_500_000 + Number(RUN);
const WEB3 = 850_000_000 + Number(RUN) * 10;
const SHARED = `shared-${RUN}`;
const CHILD_LISTED = `child-listed-${RUN}`;
const CHILD_HIDDEN = `child-hidden-${RUN}`;
const PARENT = `parent-${RUN}`;
const OWN = `own-${RUN}`;
const PROPOSAL = `proposal-${RUN}`;
const UNKNOWN = `unknown-${RUN}`;

describe.skipIf(!PLATFORM_URL || !SOURCE_URL)(
  'a Space shared from another channel (databases)',
  () => {
    let platform: Pool;
    let source: Pool;
    let hypha: string;
    let second: string;
    let m: {
      callers: typeof import('../../../access/resolve-caller');
      resolver: typeof import('../../../control-plane/resolver');
      spaces: typeof import('../spaces');
      documents: typeof import('../documents');
      membership: typeof import('../membership');
      me: typeof import('../me');
      cache: typeof import('../../../access/viewer-access');
      data: typeof import('../../../data-access');
    };
    const q = (text: string, values: unknown[] = []) =>
      platform.query(text, values);

    beforeAll(async () => {
      platform = new Pool({ connectionString: PLATFORM_URL });
      source = new Pool({ connectionString: SOURCE_URL });
      const tables = await import('@hypha-platform/storage-postgres');
      holder.platform = drizzle(platform, { schema: tables.schema });
      hypha = tables.HYPHA_CHANNEL_ID;
      m = {
        callers: await import('../../../access/resolve-caller'),
        resolver: await import('../../../control-plane/resolver'),
        spaces: await import('../spaces'),
        documents: await import('../documents'),
        membership: await import('../membership'),
        me: await import('../me'),
        cache: await import('../../../access/viewer-access'),
        data: await import('../../../data-access'),
      };
      const { createSecretStore } = await import('../../../secrets');
      const store = createSecretStore({ keyrings: {} });
      holder.pools = m.data.createChannelPools({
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

      const person = (
        db: Pool,
        id: number,
        sub: string,
        name: string | null,
        address: string | null,
      ) =>
        db.query(
          `insert into people (id, sub, name, surname, email, web3_address)
           values ($1, $2, $3, 'Surname', $4, $5)`,
          [id, sub, name, `email-sentinel-${id}@example.org`, address],
        );
      await person(platform, SAME_ID - 1, SUB, 'Vee', MEMBER);
      // The proposal's author in Hypha has the number the person has in the second channel.
      await person(
        platform,
        SAME_ID,
        `${SUB}-author`,
        'Ada',
        `0xaddress-sentinel-${RUN}`,
      );
      await person(source, SAME_ID, SUB, null, null);

      const space = (
        db: Pool,
        id: number,
        slug: string,
        web3: number,
        parent: number | null = null,
      ) =>
        db.query(
          `insert into spaces (id, title, slug, web3_space_id, parent_id, chat_room_id, location_label)
           values ($1, $2, $2, $3, $4, $5, 'Shared place')`,
          [id, slug, web3, parent, `!room-sentinel-${web3}`],
        );
      // Hypha's slugs are indexed by the trigger on `spaces`.
      await space(platform, SAME_ID + 1, PARENT, WEB3 + 3);
      await space(platform, SAME_ID, SHARED, WEB3, SAME_ID + 1);
      await space(platform, SAME_ID + 2, CHILD_LISTED, WEB3 + 1, SAME_ID);
      await space(platform, SAME_ID + 3, CHILD_HIDDEN, WEB3 + 2, SAME_ID);
      // The same number is the second channel's own Space.
      await space(source, SAME_ID, OWN, WEB3 + 5);
      await q(
        `insert into documents (creator_id, space_id, title, slug, state, web3_proposal_id)
         values ($1, $1, 'A proposal', $2, 'proposal', 77)`,
        [SAME_ID, PROPOSAL],
      );

      second = (
        await q(
          `insert into channels (slug, display_name, status) values ($1, 'Second', 'active') returning id`,
          [`second-${RUN}`],
        )
      ).rows[0].id;
      await q(
        `insert into channel_sources (channel_id, source_type, environment, purpose, level, provider, status, secret_ref)
         values ($1, 'postgres', 'production', 'main', 'L1', 'neon', 'active', $2)`,
        [second, `env:${SOURCE_ENV}`],
      );
      await q(
        `insert into client_profiles (client_id, channel_id, kind, display_name, status) values
           ($1, $2, 'integrator', 'Second app', 'active'), ($3, $4, 'integrator', 'Hypha app', 'active')`,
        [APP, second, HYPHA_APP, hypha],
      );
      await q(
        `insert into channel_client_grants (channel_id, client_id, scope_ceiling, status) values
           ($1, $2, '{spaces:read}', 'active'), ($3, $4, '{spaces:read}', 'active')`,
        [second, APP, hypha, HYPHA_APP],
      );
      await q(
        `insert into space_slugs (slug, channel_id, state, web3_space_id) values ($1, $2, 'owned', $3)`,
        [OWN, second, WEB3 + 5],
      );
      await q(
        `insert into channel_shares (channel_id, shared_with_channel_id, scope_ceiling)
         values ($1, $2, '{spaces:read}')`,
        [hypha, second],
      );
      await q(
        `insert into channel_inclusions (channel_id, included_channel_id) values ($1, $2)`,
        [second, hypha],
      );
    });

    afterAll(async () => {
      await holder.pools?.closeAll();
      if (second) {
        for (const statement of [
          `delete from channel_shares where shared_with_channel_id = $1`,
          `delete from channel_inclusions where channel_id = $1`,
          `delete from space_slugs where channel_id = $1`,
          `delete from channel_client_grants where channel_id = $1`,
          `delete from client_profiles where channel_id = $1`,
          `delete from channel_sources where channel_id = $1`,
        ])
          await q(statement, [second]);
        await q(`delete from channel_client_grants where client_id = $1`, [
          HYPHA_APP,
        ]);
        await q(`delete from client_profiles where client_id = $1`, [
          HYPHA_APP,
        ]);
        await q(`delete from channels where id = $1`, [second]);
      }
      await q(`delete from documents where slug = $1`, [PROPOSAL]);
      for (const slug of [CHILD_LISTED, CHILD_HIDDEN, SHARED, PARENT])
        await q(`delete from spaces where slug = $1`, [slug]);
      await q(`delete from people where sub = any($1::text[])`, [
        [SUB, `${SUB}-author`],
      ]);
      await source?.query(`delete from spaces where slug = $1`, [OWN]);
      await source?.query(`delete from people where sub = $1`, [SUB]);
      await platform?.end();
      await source?.end();
    });

    const setLevel = (
      web3: number,
      discoverability: number,
      access: number,
    ) => {
      chain.levels.set(web3, { discoverability, access });
      m.cache.clearChainFactsCaches();
    };
    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      setLevel(WEB3, 0, 0);
      setLevel(WEB3 + 1, 0, 2);
      setLevel(WEB3 + 2, 2, 0);
      setLevel(WEB3 + 3, 0, 2);
      setLevel(WEB3 + 5, 3, 3);
      // An open Space that is not the one behind the slug.
      setLevel(WEB3 + 7, 0, 0);
    });

    type Person = Extract<
      import('../../../access/caller').Caller,
      { kind: 'user' }
    >;

    /** The API's steps for one request, then what it serves. */
    async function as<T>(
      clientId: string,
      spaceGrants: number[] | null,
      run: (caller: Person, channelId: string) => Promise<T>,
    ) {
      const resolved = await m.callers.resolveCaller({
        kind: 'user',
        sub: SUB,
        clientId,
        scopes: ['spaces:read'],
        spaceGrants,
      });
      if (!resolved.ok) throw new Error('no platform person');
      const access = await m.resolver.resolveChannelAccess({
        clientId,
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

    type Grants = number[] | null;
    const READS = {
      space: (slug: string, client = APP, grants: Grants = null) =>
        as(client, grants, (caller, channelId) =>
          m.spaces.buildSpaceV2({ slug }, caller, channelId),
        ),
      documents: (slug: string, client = APP, grants: Grants = null) =>
        as(client, grants, (caller, channelId) =>
          m.documents.buildDocumentsListV2(
            { spaceSlug: slug },
            caller,
            channelId,
          ),
        ),
      membership: (slug: string, client = APP, grants: Grants = null) =>
        as(client, grants, (caller, channelId) =>
          m.membership.buildMyMembershipV2({
            spaceSlug: slug,
            caller,
            channelId,
          }),
        ),
      vote: (slug: string, client = APP, grants: Grants = null) =>
        as(client, grants, (caller, channelId) =>
          m.me.buildMyVoteV2(
            { spaceSlug: slug, documentSlug: PROPOSAL },
            caller,
            channelId,
          ),
        ),
    };
    const reads = Object.values(READS);

    /** Every read of the slug gives exactly the body of a slug nobody has. */
    async function expectUnknown(slug: string, grants: Grants = null) {
      for (const read of reads) {
        const body = await read(slug, APP, grants);
        expect(body).toMatchObject({ ok: false, status: 404 });
        expect(body).toEqual(await read(UNKNOWN, APP, grants));
      }
    }
    async function expectOpen(grants: Grants = null) {
      for (const read of reads)
        expect(await read(SHARED, APP, grants)).toMatchObject({ ok: true });
    }
    /** Runs `check` while a statement holds, then undoes it whatever happened. */
    async function during(
      [statement, undo]: [string, string],
      values: unknown[],
      check: () => Promise<void>,
    ) {
      const changed = await q(statement, values);
      expect(changed.rowCount).toBe(1);
      try {
        await check();
      } finally {
        await q(undo, values);
      }
    }

    it('the four reads answer, with the channel named and only the allowed fields', async () => {
      const space = await READS.space(SHARED);
      if (!space.ok) throw new Error('not open');
      expect(space.body).toMatchObject({
        slug: SHARED,
        web3SpaceId: WEB3,
        chosen: false,
        channel: { slug: 'hypha', name: expect.any(String) },
        parentSlug: PARENT,
        signalBoards: [],
        locationLabel: 'Shared place',
      });
      // A sub-space is named when it is publicly listed itself.
      expect(space.body.subspaces.map((child) => child.slug)).toEqual([
        CHILD_LISTED,
      ]);
      const { SHARED_SPACE_FIELDS } = await import(
        '../../../features/space-facts'
      );
      const allowed = [
        ...SHARED_SPACE_FIELDS,
        'chosen',
        'channel',
        'parentSlug',
        'signalBoards',
        'subspaces',
        'asOf',
        'asOfBlock',
      ];
      for (const key of Object.keys(space.body)) expect(allowed).toContain(key);
      for (const key of Object.keys(space.body.subspaces[0]!))
        expect(SHARED_SPACE_FIELDS).toContain(key);

      const documents = await READS.documents(SHARED);
      expect(documents).toMatchObject({
        ok: true,
        body: { data: [{ slug: PROPOSAL }] },
      });
      if (documents.ok)
        expect(documents.body.data[0]!.creator).toEqual({
          sub: `${SUB}-author`,
          displayName: 'Ada Surname',
          name: 'Ada',
          surname: 'Surname',
          nickname: null,
          // Given by the database when the row has none.
          slug: expect.any(String),
          avatarUrl: null,
          type: 'person',
        });
      expect(await READS.membership(SHARED)).toMatchObject({
        ok: true,
        body: { isMember: true },
      });
      expect(await READS.vote(SHARED)).toMatchObject({
        ok: true,
        body: { hasVoted: true, vote: 'yes' },
      });
      expect(JSON.stringify([space, documents])).not.toMatch(/sentinel/);
    });

    it('a person who chose specific Spaces reads it too, and their choice never opens it more', async () => {
      // SAME_ID is the number of the chosen Space here, and of the shared one there.
      await expectOpen([SAME_ID]);
      await expectOpen([]);
      expect(await READS.space(SHARED, APP, [SAME_ID])).toMatchObject({
        body: { chosen: false },
      });
      for (const access of [1, 2, 3]) {
        setLevel(WEB3, 0, access);
        await expectUnknown(SHARED, [SAME_ID]);
        await expectUnknown(SHARED);
      }
    });

    it("the app's own Space is read as before, and names no channel", async () => {
      const own = await READS.space(OWN, APP, [SAME_ID]);
      expect(own).toMatchObject({
        ok: true,
        body: { slug: OWN, id: SAME_ID, chosen: true },
      });
      if (own.ok) expect(own.body).not.toHaveProperty('channel');
    });

    const setStatus = (
      table: string,
      where: string,
      off: string,
    ): [string, string] => [
      `update ${table} set status = '${off}' where ${where}`,
      `update ${table} set status = 'active' where ${where}`,
    ];
    it.each([
      {
        name: 'the share ended',
        change: setStatus(
          'channel_shares',
          'channel_id = $1 and shared_with_channel_id = $2',
          'ended',
        ),
        both: true,
      },
      {
        name: 'the inclusion ended',
        change: setStatus(
          'channel_inclusions',
          'included_channel_id = $1 and channel_id = $2',
          'ended',
        ),
        both: true,
      },
      {
        name: 'the sharing channel is suspended',
        change: setStatus('channels', 'id = $1', 'suspended'),
        both: false,
      },
      {
        name: "the sharing channel's source is suspended",
        change: setStatus('channel_sources', 'channel_id = $1', 'suspended'),
        both: false,
      },
    ])('$name: gone at the next request', async ({ change, both }) => {
      await expectOpen();
      await during(change, both ? [hypha, second] : [hypha], () =>
        expectUnknown(SHARED),
      );
      await expectOpen();
    });

    it('the receiving channel is suspended: the share gives nothing', async () => {
      const { findSharedSpaceSource } = await import(
        '../../../control-plane/shared-source'
      );
      const find = () =>
        findSharedSpaceSource({ slug: SHARED, receiverChannelId: second });
      expect(await find()).toMatchObject({ web3SpaceId: WEB3 });
      await during(
        setStatus('channels', 'id = $1', 'suspended'),
        [second],
        async () => expect(await find()).toBeNull(),
      );
    });

    it.each([
      [
        'a reserved slug',
        `state = 'reserved', operation_id = 'op', expires_at = now() + interval '1 day'`,
      ],
      ['another on-chain id in the index', `web3_space_id = web3_space_id + 7`],
      ['no on-chain id in the index', `web3_space_id = null`],
    ])('%s is not found', async (_name, change) => {
      await during(
        [
          `update space_slugs set ${change} where slug = $1`,
          `update space_slugs set state = 'owned', operation_id = null, expires_at = null, web3_space_id = ${WEB3} where slug = $1`,
        ],
        [SHARED],
        () => expectUnknown(SHARED),
      );
    });

    it('a Space that takes the slug after the check is not read', async () => {
      const { openSharedSpace } = await import(
        '../../../access/shared-sources'
      );
      const features = await Promise.all([
        import('../../../features/get-space'),
        import('../../../features/list-proposals'),
        import('../../../features/get-my-membership'),
        import('../../../features/get-my-vote'),
      ]);
      const opened = await as(APP, null, (caller, channelId) =>
        openSharedSpace(SHARED, { actor: caller, channelId }),
      );
      if (!opened || 'ok' in opened) throw new Error('not open');
      const [space, proposals, membership, vote] = features;
      const all = () =>
        Promise.all([
          space.getSpace({ slug: SHARED }, opened.ctx),
          proposals.listProposals(
            { spaceSlug: SHARED, paging: { offset: 0, limit: 10 } },
            opened.ctx,
          ),
          membership.getMyMembership({ spaceSlug: SHARED }, opened.ctx),
          vote.getMyVote(
            { spaceSlug: SHARED, documentSlug: PROPOSAL },
            opened.ctx,
          ),
        ]);
      for (const result of await all()) expect(result.ok).toBe(true);
      // The new one is publicly open too, so only its on-chain id tells it apart.
      await during(
        [
          `update spaces set web3_space_id = ${WEB3 + 7} where slug = $1`,
          `update spaces set web3_space_id = ${WEB3} where slug = $1`,
        ],
        [SHARED],
        async () => {
          for (const result of await all())
            expect(result).toMatchObject({ ok: false, code: 'not_found' });
        },
      );
    });

    const giveToSecond = (): [string, string] => [
      `update space_slugs set channel_id = '${second}' where slug = $1`,
      `update space_slugs set channel_id = '${hypha}' where slug = $1`,
    ];

    it('a slug the index gives to the receiving channel is not looked for elsewhere', async () => {
      await during(giveToSecond(), [SHARED], () => expectUnknown(SHARED));
    });

    it("a hidden Space of the receiving channel is never answered by the other's, even unindexed", async () => {
      await source.query(
        `insert into spaces (title, slug, web3_space_id) values ('Own', $1, $2)`,
        [SHARED, WEB3 + 6],
      );
      setLevel(WEB3 + 6, 3, 3);
      try {
        await expectUnknown(SHARED, []);
      } finally {
        await source.query(`delete from spaces where slug = $1`, [SHARED]);
      }
    });

    it('a sub-space the index does not give to the sharing channel is left out', async () => {
      await during(giveToSecond(), [CHILD_LISTED], async () => {
        expect(await READS.space(SHARED)).toMatchObject({
          body: { subspaces: [] },
        });
      });
    });

    it('a level that cannot be read answers "try later", never the Space', async () => {
      chain.levels.delete(WEB3);
      m.cache.clearChainFactsCaches();
      for (const read of reads)
        expect(await read(SHARED)).toMatchObject({
          ok: false,
          code: 'access_check_failed',
        });
    });

    it('while the sharing database cannot be opened, only an open Space says "try later"', async () => {
      const shared = await import('../../../control-plane/shared-source');
      const prepare = vi
        .spyOn(shared, 'prepareSharedSource')
        .mockRejectedValue(new Error('down'));
      try {
        for (const read of reads)
          expect(await read(SHARED)).toMatchObject({
            ok: false,
            code: 'access_check_failed',
          });
        setLevel(WEB3, 0, 2);
        await expectUnknown(SHARED);
      } finally {
        prepare.mockRestore();
      }
    });

    it('sharing has one direction', async () => {
      setLevel(WEB3 + 5, 0, 0);
      for (const read of reads)
        expect(await read(OWN, HYPHA_APP)).toMatchObject({
          ok: false,
          status: 404,
        });
    });

    it("nothing is written in the sharer's database", async () => {
      const counts = async () =>
        (
          await q(
            `select tablename, (xpath('/row/c/text()', query_to_xml(
                format('select count(*) as c from public.%I', tablename), false, true, '')))[1]::text as c
               from pg_tables where schemaname = 'public' order by 1`,
          )
        ).rows;
      const before = await counts();
      await expectOpen();
      expect(await counts()).toEqual(before);
    });

    // The bound-channel check also runs on live MCP requests: the same features, called as the MCP
    // calls them, through the real `connectionFor`.
    it('in their own channel, reads, a write and the Space picker work as before', async () => {
      const { listSpaces } = await import('../../../features/list-spaces');
      const { getSpace } = await import('../../../features/get-space');
      const { listProposals } = await import(
        '../../../features/list-proposals'
      );
      const { listSignals } = await import('../../../features/list-signals');
      const { listQuests } = await import('../../../features/list-quests');
      const { listCompassSections } = await import(
        '../../../features/list-compass-sections'
      );
      const { listQuestDrafts } = await import(
        '../../../features/list-quest-drafts'
      );
      const { createQuestDraft } = await import(
        '../../../features/create-quest-draft'
      );
      const { mcpClientOrigin } = await import('../../../origin');
      const paging = { offset: 0, limit: 5 };

      for (const { client, spaceSlug, db } of [
        { client: HYPHA_APP, spaceSlug: SHARED, db: platform },
        { client: APP, spaceSlug: OWN, db: source },
      ]) {
        await as(client, null, async (actor, channelId) => {
          const ctx = { actor, channelId };
          const write = {
            actor: {
              ...actor,
              via: { ...actor.via!, scopes: ['spaces:read', 'quests:write'] },
            },
            channelId,
            origin: mcpClientOrigin({ clientId: client, clientName: null }),
          };
          const results = {
            listSpaces: await listSpaces(
              { slugs: [spaceSlug], parentOnly: false },
              ctx,
            ),
            getSpace: await getSpace({ slug: spaceSlug }, ctx),
            listProposals: await listProposals({ spaceSlug, paging }, ctx),
            listSignals: await listSignals({ spaceSlug, paging }, ctx),
            listQuests: await listQuests({ spaceSlug, paging }, ctx),
            listCompassSections: await listCompassSections({ spaceSlug }, ctx),
            listQuestDrafts: await listQuestDrafts({ spaceSlug }, ctx),
            createQuestDraft: await createQuestDraft(
              { spaceSlug, title: 'Draft', goal: 'Goal' },
              write,
              { rateLimiter: { take: async () => ({ ok: true }) } as never },
            ),
          };
          for (const [name, result] of Object.entries(results))
            expect(result, `${name} ${spaceSlug}`).toMatchObject({ ok: true });

          // The same person with another channel's id reaches no database.
          const other = channelId === hypha ? second : hypha;
          expect(
            await getSpace({ slug: spaceSlug }, { actor, channelId: other }),
          ).toMatchObject({ ok: false, code: 'access_check_failed' });
        });
        await db.query(`delete from space_quest_drafts where space_id = $1`, [
          SAME_ID,
        ]);

        // The picker: a look without a client's choice, at the person's own Spaces.
        const resolved = await m.callers.resolveCaller({
          kind: 'user',
          sub: SUB,
          clientId: null,
          scopes: [],
          spaceGrants: null,
        });
        if (!resolved.ok) throw new Error('no person');
        const channelId = client === APP ? second : hypha;
        const bound = await m.callers.bindCallerToChannel(
          resolved.caller,
          channelId,
          { onMissing: 'refuse' },
        );
        if (!bound.ok) throw new Error('not bound');
        expect(
          await listSpaces(
            {
              mine: true,
              authoritative: true,
              parentOnly: false,
              slugs: [spaceSlug],
            },
            { actor: bound.caller, channelId },
          ),
        ).toMatchObject({ ok: true, data: { items: [{ slug: spaceSlug }] } });
      }
    });
  },
);
