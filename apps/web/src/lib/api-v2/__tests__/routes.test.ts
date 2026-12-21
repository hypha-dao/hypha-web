import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TEST_ISSUER,
  TEST_PERSON,
  createTestIssuer,
} from '../../__tests__/test-issuer';
import { badLimits } from '../../../../../../packages/core/src/api-v2/server/request';

/**
 * Route contract for every `/api/v2` read (#3009): each route file, as Next loads it, goes through
 * the one helper (token and audience, scope, the app's channel and its grant) and hands its
 * parsed query, the person and the channel to its core builder. Builders are faked here; their
 * shapes are tested in core.
 */

const ORIGIN = 'https://app.example.com';
const API = `${ORIGIN}/api/v2`;
const CHANNEL_ID = '44444444-4444-4444-8444-444444444444';

const state = vi.hoisted(() => ({
  keys: undefined as unknown,
  channel: 'ok' as 'ok' | 'channel_inactive' | 'grant_inactive',
}));

const builders = vi.hoisted(() => ({
  buildSpacesListV2: vi.fn(),
  buildSpaceV2: vi.fn(),
  buildDocumentsListV2: vi.fn(),
  buildMyMembershipV2: vi.fn(),
  buildMyVoteV2: vi.fn(),
  buildMeV2: vi.fn(),
}));

vi.mock('@hypha-platform/core/server', async () => ({
  ...(await import(
    '../../../../../../packages/core/src/api-v2/response-headers'
  )),
  ...builders,
}));

vi.mock('../wiring', async () => {
  const { createApiV2 } = await import('../request-handler');
  const { loadApiV2Config } = await import('../config');
  const config = loadApiV2Config({
    enabled: true,
    issuer: TEST_ISSUER,
    resources: [API],
    allowedPersonIds: new Set([TEST_PERSON]),
    scopesForResource: () => [
      'spaces:read',
      'agreements:vote',
      'offline_access',
    ],
  });
  const deps = {
    getConfig: () => config,
    resourceEnabled: async () => true,
    resolve: async () => ({
      ok: true,
      caller: {
        kind: 'user',
        identity: { sub: TEST_PERSON },
        address: '0x1',
        via: { clientId: 'c', scopes: ['spaces:read'], spaceGrants: null },
      },
    }),
    resolveChannel: async () =>
      state.channel === 'ok'
        ? {
            ok: true,
            channelId: CHANNEL_ID,
            slug: 'argonauts',
            ceiling: ['spaces:read', 'offline_access'],
            publishVotesOnChain: true,
          }
        : { ok: false, code: state.channel },
    bindPerson: async (caller: { identity: object; address: string }) => ({
      ok: true,
      caller: {
        kind: 'user',
        person: { ...caller.identity, id: 9 },
        address: caller.address,
      },
    }),
    log: () => undefined,
    get keys() {
      return state.keys;
    },
  };
  return { apiV2Route: createApiV2(deps as never).route };
});

let issuer: Awaited<ReturnType<typeof createTestIssuer>>;
beforeAll(async () => {
  issuer = await createTestIssuer();
  state.keys = issuer.keys;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
beforeEach(() => {
  state.channel = 'ok';
  for (const fn of Object.values(builders)) {
    fn.mockReset();
    fn.mockResolvedValue({ ok: true, body: { sentinel: 'body-987654321' } });
  }
});

type Route = {
  name: string;
  file: string;
  path: string;
  params: Record<string, string>;
  builder: keyof typeof builders;
  /** The arguments the builder must receive for `path`. */
  expected: unknown[];
};

const CALLER = expect.objectContaining({
  kind: 'user',
  person: expect.objectContaining({ id: 9 }),
});

const ROUTES: Route[] = [
  {
    name: 'GET /spaces',
    file: 'spaces/route.ts',
    path: '/spaces?include=visibility,governance&parentOnly=false&omitArchived=true&omitSandbox=true&chosen=true&channels=all&cursor=abc&pageSize=5&web3SpaceIds=7,x,9',
    params: {},
    builder: 'buildSpacesListV2',
    expected: [
      {
        web3SpaceIds: [7, 9],
        slugs: undefined,
        parentOnly: false,
        omitArchived: true,
        omitSandbox: true,
        chosen: true,
        channels: 'all',
        cursor: 'abc',
        page: undefined,
        pageSize: 5,
        include: 'visibility,governance',
      },
      CALLER,
      CHANNEL_ID,
    ],
  },
  {
    name: 'GET /spaces/{slug}',
    file: 'spaces/[spaceSlug]/route.ts',
    path: '/spaces/alpha?include=visibility,governance,counts',
    params: { spaceSlug: 'alpha' },
    builder: 'buildSpaceV2',
    expected: [
      { slug: 'alpha', include: 'visibility,governance,counts' },
      CALLER,
      CHANNEL_ID,
    ],
  },
  {
    name: 'GET /spaces/{slug}/documents',
    file: 'spaces/[spaceSlug]/documents/route.ts',
    path: '/spaces/alpha/documents?include=tally&pageSize=50&state=proposal',
    params: { spaceSlug: 'alpha' },
    builder: 'buildDocumentsListV2',
    expected: [
      {
        spaceSlug: 'alpha',
        page: undefined,
        pageSize: 50,
        state: 'proposal',
        searchTerm: undefined,
        direction: undefined,
        include: 'tally',
      },
      CALLER,
      CHANNEL_ID,
    ],
  },
  {
    name: 'GET /spaces/{slug}/memberships/me',
    file: 'spaces/[spaceSlug]/memberships/me/route.ts',
    path: '/spaces/alpha/memberships/me',
    params: { spaceSlug: 'alpha' },
    builder: 'buildMyMembershipV2',
    expected: [{ spaceSlug: 'alpha', caller: CALLER, channelId: CHANNEL_ID }],
  },
  {
    name: 'GET /spaces/{slug}/documents/{documentSlug}/voting/me',
    file: 'spaces/[spaceSlug]/documents/[documentSlug]/voting/me/route.ts',
    path: '/spaces/alpha/documents/p-1/voting/me',
    params: { spaceSlug: 'alpha', documentSlug: 'p-1' },
    builder: 'buildMyVoteV2',
    expected: [{ spaceSlug: 'alpha', documentSlug: 'p-1' }, CALLER, CHANNEL_ID],
  },
  {
    name: 'GET /people/me',
    file: 'people/me/route.ts',
    path: '/people/me?include=address',
    params: {},
    builder: 'buildMeV2',
    expected: [{ include: 'address' }, CALLER, CHANNEL_ID],
  },
];

const ROUTES_DIR = resolve(__dirname, '../../../app/api/v2');

async function load(route: Route) {
  const mod = (await import(
    /* @vite-ignore */ resolve(ROUTES_DIR, route.file)
  )) as {
    GET: (req: Request, ctx: { params: Promise<unknown> }) => Promise<Response>;
  };
  return (token?: string) =>
    mod.GET(
      new Request(`${API}${route.path}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      }),
      { params: Promise.resolve(route.params) },
    );
}

const expectHeaders = (r: Response) => {
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  expect(r.headers.get('vary')).toBe('Authorization');
};

describe.each(ROUTES)('$name', (route) => {
  it('401 without a token', async () => {
    const r = await (await load(route))();
    expect(r.status).toBe(401);
    expectHeaders(r);
    expect(builders[route.builder]).not.toHaveBeenCalled();
  });

  it('401 for a token of another audience', async () => {
    const r = await (
      await load(route)
    )(await issuer.sign(`${ORIGIN}/mcp/argonauts`));
    expect(r.status).toBe(401);
    expect(builders[route.builder]).not.toHaveBeenCalled();
  });

  it('403 without spaces:read', async () => {
    const r = await (
      await load(route)
    )(await issuer.sign(API, { scope: 'offline_access' }));
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: 'insufficient_scope' });
    expect(builders[route.builder]).not.toHaveBeenCalled();
  });

  it.each(['channel_inactive', 'grant_inactive'] as const)(
    '403 when %s',
    async (code) => {
      state.channel = code;
      const r = await (await load(route))(await issuer.sign(API));
      expect(r.status).toBe(403);
      expect(await r.json()).toMatchObject({ code });
      expectHeaders(r);
      expect(builders[route.builder]).not.toHaveBeenCalled();
    },
  );

  it("200: its builder gets the parsed query, the person and the app's channel", async () => {
    const r = await (await load(route))(await issuer.sign(API));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ sentinel: 'body-987654321' });
    expectHeaders(r);
    expect(builders[route.builder]).toHaveBeenCalledWith(...route.expected);
  });

  it("a builder's 400 is passed on with its code", async () => {
    builders[route.builder].mockResolvedValue({
      ok: false,
      status: 400,
      error: 'Unknown include block',
      code: 'invalid_include',
    });
    const r = await (await load(route))(await issuer.sign(API));
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ code: 'invalid_include' });
    expectHeaders(r);
  });
});

describe('query values as they arrive in the URL', () => {
  const documents = ROUTES.find((r) => r.builder === 'buildDocumentsListV2')!;
  const spaces = ROUTES.find((r) => r.builder === 'buildSpacesListV2')!;

  it.each([
    [documents, '/spaces/alpha/documents?page=1e5', 400],
    [documents, '/spaces/alpha/documents?page=1e20', 400],
    [documents, '/spaces/alpha/documents?pageSize=5x', 400],
    [documents, '/spaces/alpha/documents?page=2.5', 400],
    [documents, '/spaces/alpha/documents?page=2&pageSize=5', 200],
    [spaces, '/spaces?web3SpaceIds=7,2147483648', 400],
    [spaces, '/spaces?web3SpaceIds=7,2147483647', 200],
  ])('$1 answers %3$i', async (route, path, status) => {
    const reached = vi.fn();
    builders[route.builder].mockImplementation(async (query) => {
      const refused = badLimits(query);
      if (refused) return refused;
      reached();
      return { ok: true, body: {} };
    });
    const call = await load({ ...route, path });
    const r = await call(await issuer.sign(API));
    expect(r.status).toBe(status);
    expect(reached).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
    if (status === 400)
      expect(await r.json()).toMatchObject({ code: 'invalid_input' });
  });
});

describe('route files cannot bypass the helper', () => {
  it.each(ROUTES.map((r) => r.file))(
    '%s exports GET through apiV2Route only and builds no response',
    (file) => {
      const source = readFileSync(resolve(ROUTES_DIR, file), 'utf8');
      expect(source).toMatch(/export const GET = apiV2Route\b/);
      expect(source).not.toMatch(
        /export\s+(async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/,
      );
      expect(source).not.toMatch(
        /export const (POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/,
      );
      expect(source).not.toMatch(
        /NextResponse|new Response\(|Response\.json\(/,
      );
      expect(source).toMatch(/runtime\s*=\s*'nodejs'/);
    },
  );
});
