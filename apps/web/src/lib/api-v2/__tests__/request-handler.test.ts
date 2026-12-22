import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  ChannelAccess,
  ChannelAccessInput,
} from '@hypha-platform/core/server';
import {
  TEST_CLIENT,
  TEST_ISSUER,
  TEST_PERSON,
  createTestIssuer,
} from '../../__tests__/test-issuer';
import { API_V2_METADATA_PATH, loadApiV2Config } from '../config';
import {
  createApiV2,
  type ApiV2Deps,
  type ApiV2Context,
  type ApiV2Result,
} from '../request-handler';

// The header wrapper is core's own; the rest of core is not needed here.
vi.mock('@hypha-platform/core/server', async () => ({
  ...(await import(
    '../../../../../../packages/core/src/api-v2/response-headers'
  )),
}));

const ORIGIN = 'https://app.example.com';
const API = `${ORIGIN}/api/v2`;
const MCP = `${ORIGIN}/mcp/hypha`;
const ARGONAUTS_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_CLIENT = 'other-app-client';

let issuer: Awaited<ReturnType<typeof createTestIssuer>>;
beforeAll(async () => {
  issuer = await createTestIssuer();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

/** Each client's own channel, as `client_profiles` says (the two-channel case). */
const OWN_CHANNEL: Record<string, { id: string; slug: string }> = {
  [TEST_CLIENT]: { id: ARGONAUTS_ID, slug: 'argonauts' },
  [OTHER_CLIENT]: { id: OTHER_ID, slug: 'other' },
};

function setup(
  over: Partial<ApiV2Deps> & {
    resources?: string[];
    asEnabled?: boolean;
    channel?: (input: ChannelAccessInput) => ChannelAccess;
  } = {},
) {
  const channelCalls: ChannelAccessInput[] = [];
  const bound: { channelId: string }[] = [];
  const logs: unknown[] = [];
  const config = loadApiV2Config(
    over.asEnabled === false
      ? { enabled: false }
      : {
          enabled: true,
          issuer: TEST_ISSUER,
          resources: over.resources ?? [MCP, API],
          allowedPersonIds: new Set([TEST_PERSON]),
          scopesForResource: () => [
            'spaces:read',
            'agreements:vote',
            'offline_access',
          ],
        },
  );
  const deps: ApiV2Deps = {
    getConfig: () => config,
    resourceEnabled: async () => true,
    resolve: async (claims) =>
      ({
        ok: true,
        caller: {
          kind: 'user',
          identity: { sub: claims.sub, slug: 'person-slug' },
          address: '0x1',
          via: {
            clientId: claims.clientId,
            scopes: claims.scopes,
            spaceGrants: null,
          },
        },
      } as never),
    resolveChannel: async (input) => {
      channelCalls.push(input);
      if (over.channel) return over.channel(input);
      const own = OWN_CHANNEL[input.clientId];
      if (!own) return { ok: false, code: 'grant_missing' };
      return {
        ok: true,
        channelId: own.id,
        slug: own.slug,
        ceiling: ['spaces:read', 'agreements:vote', 'offline_access'],
        publishVotesOnChain: true,
      };
    },
    bindPerson: async (caller, channelId) => {
      bound.push({ channelId });
      return {
        ok: true,
        caller: {
          kind: 'user',
          person: { ...caller.identity, id: 5 },
          address: caller.address,
          via: caller.via,
        } as never,
      };
    },
    keys: issuer.keys as never,
    log: (entry) => logs.push(entry),
    ...over,
  };
  // The tests call routes without URL params; Next always passes the context.
  const real = createApiV2(deps);
  const api = {
    route<P = Record<string, never>>(
      handler: (ctx: ApiV2Context, params: P) => Promise<ApiV2Result>,
    ) {
      const serve = real.route<P>(handler);
      return (
        request: Request,
        context = { params: Promise.resolve({} as P) },
      ) => serve(request, context);
    },
  };
  return { api, metadata: real.metadata, channelCalls, bound, logs };
}

const get = (token?: string, url = `${API}/spaces`) =>
  new Request(url, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

const ok = (body: unknown): Promise<ApiV2Result> =>
  Promise.resolve({ ok: true, body });

const expectHeaders = (r: Response) => {
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  expect(r.headers.get('vary')).toBe('Authorization');
};

describe('the exported handler', () => {
  it('has a required second argument, as Next checks for route files at build time', () => {
    // Fails `check-types` if the context becomes optional: Next's build refuses
    // `RouteContext | undefined`, and only the build generates that check.
    type Second = Parameters<
      ReturnType<ReturnType<typeof createApiV2>['route']>
    >[1];
    const required: undefined extends Second ? false : true = true;
    expect(required).toBe(true);
  });
});

describe('the API exists and is on', () => {
  it('404 when the authorization server is off or lists no /api/v2 resource', async () => {
    for (const s of [
      setup({ asEnabled: false }),
      setup({ resources: [MCP] }),
      // Only the exact path is the API resource.
      setup({ resources: [MCP, `${ORIGIN}/api/v2/`, `${ORIGIN}/api`] }),
    ]) {
      const handler = vi.fn(() => ok({}));
      const r = await s.api.route(handler)(get(await issuer.sign(API)));
      expect(r.status).toBe(404);
      expect(await r.json()).toEqual({ error: 'Not found', code: 'not_found' });
      expectHeaders(r);
      expect(handler).not.toHaveBeenCalled();
    }
  });

  it("503 when the API resource's row is disabled, before any token is read", async () => {
    const resourceEnabled = vi.fn(async () => false);
    const { api, channelCalls } = setup({ resourceEnabled });
    const r = await api.route(() => ok({}))(get());
    expect(r.status).toBe(503);
    expect(r.headers.get('retry-after')).toBe('300');
    expect(await r.json()).toMatchObject({ code: 'temporarily_unavailable' });
    expect(resourceEnabled).toHaveBeenCalledWith(API);
    expect(channelCalls).toEqual([]);
    expectHeaders(r);
  });
});

describe('the token', () => {
  it('401 without a token, with the challenge and a code', async () => {
    const { api } = setup();
    const r = await api.route(() => ok({}))(get());
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toContain('Bearer');
    expect(await r.json()).toEqual({
      error: 'invalid_request',
      code: 'invalid_request',
    });
    expectHeaders(r);
  });

  it('401 for a token issued for another resource (the MCP)', async () => {
    const { api, channelCalls } = setup();
    const r = await api.route(() => ok({}))(get(await issuer.sign(MCP)));
    expect(r.status).toBe(401);
    expect(await r.json()).toMatchObject({ code: 'invalid_token' });
    expect(channelCalls).toEqual([]);
  });

  it('403 insufficient_scope without spaces:read', async () => {
    const { api } = setup();
    const r = await api.route(() => ok({}))(
      get(await issuer.sign(API, { scope: 'agreements:vote' })),
    );
    expect(r.status).toBe(403);
    expect(r.headers.get('www-authenticate')).toContain('insufficient_scope');
    expect(await r.json()).toMatchObject({ code: 'insufficient_scope' });
  });

  it('403 person_required for a token not acting for a person', async () => {
    const { api } = setup();
    const r = await api.route(() => ok({}))(
      get(await issuer.sign(API, { extra: { caller: 'service' } })),
    );
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: 'person_required' });
  });
});

describe("the app's own channel", () => {
  it("asks for the client's own channel: no slug, the API resource names none", async () => {
    const { api, channelCalls } = setup();
    await api.route(() => ok({}))(get(await issuer.sign(API)));
    expect(channelCalls).toEqual([
      expect.objectContaining({
        clientId: TEST_CLIENT,
        channelSlug: null,
        audienceChannels: [null],
      }),
    ]);
  });

  it.each([
    ['channel_inactive', 403],
    ['grant_missing', 403],
    ['grant_inactive', 403],
    ['source_unavailable', 503],
  ] as const)(
    '%s is refused with %i and runs no handler',
    async (code, status) => {
      const handler = vi.fn(() => ok({}));
      const { api, bound, logs } = setup({
        channel: () => ({ ok: false, code }),
      });
      const r = await api.route(handler)(get(await issuer.sign(API)));
      expect(r.status).toBe(status);
      const body = await r.json();
      expect(body).toMatchObject({ code });
      expect(typeof body.message).toBe('string');
      expectHeaders(r);
      expect(handler).not.toHaveBeenCalled();
      // No person row is created for a refused request.
      expect(bound).toEqual([]);
      expect(logs).toEqual([expect.objectContaining({ outcome: code })]);
    },
  );

  it('a grant whose ceiling lost spaces:read is scope_not_allowed (403)', async () => {
    const { api } = setup({
      channel: () => ({
        ok: true,
        channelId: ARGONAUTS_ID,
        slug: 'argonauts',
        ceiling: ['offline_access'],
        publishVotesOnChain: true,
      }),
    });
    const r = await api.route(() => ok({}))(get(await issuer.sign(API)));
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: 'scope_not_allowed' });
  });

  it('no Hypha profile is 403 no_profile', async () => {
    const { api } = setup({
      resolve: async () => ({
        ok: false,
        code: 'no_profile',
        message: 'No Hypha profile exists for this account.',
      }),
    });
    const r = await api.route(() => ok({}))(get(await issuer.sign(API)));
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: 'no_profile' });
  });

  it('the rate slot answers 429 with Retry-After', async () => {
    const { api } = setup({
      slot: { take: () => ({ ok: false, retryAfterSeconds: 7 }) },
    });
    const r = await api.route(() => ok({}))(get(await issuer.sign(API)));
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBe('7');
    expect(await r.json()).toMatchObject({ code: 'rate_limited' });
    expectHeaders(r);
  });
});

describe('the handler', () => {
  it('gets the person bound in the channel, the channel and the params; its body is the response', async () => {
    const { api, bound } = setup();
    const handler = vi.fn(async (ctx, params: { spaceSlug: string }) => ({
      ok: true as const,
      body: {
        channel: ctx.channel.slug,
        person: ctx.caller.person.id,
        params,
      },
    }));
    const r = await api.route(handler)(get(await issuer.sign(API)), {
      params: Promise.resolve({ spaceSlug: 'alpha' }),
    });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      channel: 'argonauts',
      person: 5,
      params: { spaceSlug: 'alpha' },
    });
    expect(bound).toEqual([{ channelId: ARGONAUTS_ID }]);
    expectHeaders(r);
  });

  it("a builder's failure keeps its status and code", async () => {
    const { api } = setup();
    const r = await api.route(async () => ({
      ok: false,
      status: 404,
      error: 'Not found',
      code: 'not_found',
      message: 'Space not found',
    }))(get(await issuer.sign(API)));
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({
      error: 'Not found',
      code: 'not_found',
      message: 'Space not found',
    });
    expectHeaders(r);
  });

  it('an exception is a 500 with no detail and the headers', async () => {
    const { api } = setup();
    const r = await api.route(async () => {
      throw new Error('secret-sentinel-detail');
    })(get(await issuer.sign(API)));
    expect(r.status).toBe(500);
    const text = await r.text();
    expect(JSON.parse(text)).toEqual({
      error: 'Internal error',
      code: 'server_error',
    });
    expect(text).not.toContain('secret-sentinel-detail');
    expectHeaders(r);
  });
});

describe('two channels: each app reads only its own channel', () => {
  // One store per channel, standing in for each channel's own database.
  const STORES: Record<string, { slug: string }[]> = {
    [ARGONAUTS_ID]: [{ slug: 'argonauts-space-987654321' }],
    [OTHER_ID]: [{ slug: 'other-space-123456789' }],
  };
  const listSpaces = vi.fn(
    async ({ channel }: { channel: { id: string } }) => ({
      ok: true as const,
      body: { data: STORES[channel.id] ?? [], pagination: null },
    }),
  );

  it("each client's token reads its own channel's data, and never the other's", async () => {
    const { api, bound } = setup();
    const route = api.route((ctx) => listSpaces(ctx));

    const a = await route(get(await issuer.sign(API)));
    const b = await route(
      get(await issuer.sign(API, { extra: { client_id: OTHER_CLIENT } })),
    );
    const aText = await a.text();
    const bText = await b.text();
    expect(JSON.parse(aText).data).toEqual(STORES[ARGONAUTS_ID]);
    expect(JSON.parse(bText).data).toEqual(STORES[OTHER_ID]);
    expect(aText).not.toContain('123456789');
    expect(bText).not.toContain('987654321');
    // The person's row was looked up (or created) in each request's own channel.
    expect(bound).toEqual([
      { channelId: ARGONAUTS_ID },
      { channelId: OTHER_ID },
    ]);
  });

  it('a client with no channel of its own reads nothing (grant_missing)', async () => {
    const { api } = setup();
    const handler = vi.fn(() => ok({}));
    const r = await api.route(handler)(
      get(await issuer.sign(API, { extra: { client_id: 'stranger-client' } })),
    );
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: 'grant_missing' });
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('protected-resource metadata (RFC 9728)', () => {
  const URL_PATH = '/.well-known/oauth-protected-resource/api/v2';
  const METADATA = `${ORIGIN}${URL_PATH}`;
  const ask = (url = METADATA, headers: Record<string, string> = {}) =>
    new Request(url, { headers });

  it('names the resource as configured, the issuer and only the advertised scopes', async () => {
    const r = await setup().metadata(ask());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      resource: API,
      authorization_servers: [TEST_ISSUER],
      // `agreements:vote` is accepted by the resource and not listed.
      scopes_supported: ['spaces:read', 'offline_access'],
      bearer_methods_supported: ['header'],
      resource_name: 'Hypha',
    });
    expectHeaders(r);
  });

  it('404 while the API does not exist here', async () => {
    for (const s of [
      setup({ asEnabled: false }),
      setup({ resources: [MCP] }),
      setup({ resources: [MCP, `${ORIGIN}/api/v2/`] }),
    ]) {
      const r = await s.metadata(ask());
      expect(r.status).toBe(404);
      expectHeaders(r);
    }
  });

  it('404 on a host other than the resource, without reading the switch', async () => {
    const resourceEnabled = vi.fn(async () => true);
    const { metadata } = setup({ resourceEnabled });
    for (const request of [
      ask(`https://other.example.com${URL_PATH}`),
      ask(METADATA, { host: 'other.example.com' }),
    ])
      expect((await metadata(request)).status).toBe(404);
    expect(resourceEnabled).not.toHaveBeenCalled();
  });

  it('503 while the resource row is disabled', async () => {
    const r = await setup({
      resourceEnabled: async () => false,
    }).metadata(ask());
    expect(r.status).toBe(503);
    expect(r.headers.get('retry-after')).toBe('300');
    expectHeaders(r);
  });

  it('is served by the route at the path every challenge names', async () => {
    const handler = vi.fn();
    vi.doMock('../wiring', () => ({ apiV2Metadata: handler }));
    const route = await import(
      resolve(__dirname, `../../../app${API_V2_METADATA_PATH}/route.ts`)
    );
    expect(route.GET).toBe(handler);
    vi.doUnmock('../wiring');
  });

  it('every guard challenge points to it, well formed', async () => {
    const { api } = setup();
    const pointer = `resource_metadata="${METADATA}"`;
    const serve = api.route(() => ok({}));

    const missing = await serve(get());
    expect(missing.headers.get('www-authenticate')).toBe(
      `Bearer error="invalid_request", ${pointer}`,
    );
    const wrong = await serve(get(await issuer.sign(MCP)));
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get('www-authenticate')).toBe(
      `Bearer error="invalid_token", ${pointer}`,
    );
    const noScope = await serve(
      get(await issuer.sign(API, { scope: 'offline_access' })),
    );
    expect(noScope.status).toBe(403);
    expect(noScope.headers.get('www-authenticate')).toBe(
      `Bearer error="insufficient_scope", scope="spaces:read", ${pointer}`,
    );
  });
});
