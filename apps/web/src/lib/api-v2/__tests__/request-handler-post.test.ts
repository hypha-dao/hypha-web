import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  TEST_CLIENT,
  TEST_ISSUER,
  TEST_PERSON,
  createTestIssuer,
} from '../../__tests__/test-issuer';
import { loadApiV2Config } from '../config';
import {
  MAX_BODY_BYTES,
  createApiV2,
  type ApiV2Context,
  type ApiV2Deps,
  type ApiV2Result,
} from '../request-handler';

/**
 * The helper's write routes (#3010): a scope per route, checked against the token, the grant's
 * ceiling and the resource's list; a `POST` body read only after the request is authorized, as
 * JSON, within a size limit; the handler's status and `Retry-After` passed through.
 */
vi.mock('@hypha-platform/core/server', async () => ({
  ...(await import(
    '../../../../../../packages/core/src/api-v2/response-headers'
  )),
}));

const API = 'https://app.example.com/api/v2';
const CHANNEL_ID = '22222222-2222-4222-8222-222222222222';
const ALL = [
  'spaces:read',
  'agreements:vote',
  'spaces:create',
  'offline_access',
];

let issuer: Awaited<ReturnType<typeof createTestIssuer>>;
beforeAll(async () => {
  issuer = await createTestIssuer();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

function setup(
  over: {
    ceiling?: string[];
    resourceScopes?: string[];
    resources?: string[];
  } = {},
) {
  const config = loadApiV2Config({
    enabled: true,
    issuer: TEST_ISSUER,
    resources: over.resources ?? [API],
    allowedPersonIds: new Set([TEST_PERSON]),
    scopesForResource: () => over.resourceScopes ?? ALL,
  });
  const deps: ApiV2Deps = {
    getConfig: () => config,
    resourceEnabled: async () => true,
    resolve: async (claims) =>
      ({
        ok: true,
        caller: {
          kind: 'user',
          identity: { sub: claims.sub },
          address: '0x1',
          via: {
            clientId: claims.clientId,
            scopes: claims.scopes,
            spaceGrants: null,
          },
        },
      } as never),
    resolveChannel: async () => ({
      ok: true,
      channelId: CHANNEL_ID,
      slug: 'argonauts',
      ceiling: over.ceiling ?? ALL,
      publishVotesOnChain: true,
    }),
    bindPerson: async (caller) => ({
      ok: true,
      caller: {
        kind: 'user',
        person: { ...caller.identity, id: 5 },
        address: caller.address,
        via: caller.via,
      } as never,
    }),
    keys: issuer.keys as never,
    log: () => undefined,
  };
  const { route } = createApiV2(deps);
  const ctx = { params: Promise.resolve({}) };
  return {
    post: (
      handler: (c: ApiV2Context) => Promise<ApiV2Result>,
      scope = 'spaces:create',
    ) => {
      const serve = route.post(handler, { scope });
      return (request: Request) => serve(request, ctx);
    },
    get: (
      handler: (c: ApiV2Context) => Promise<ApiV2Result>,
      scope?: string,
    ) => {
      const serve = route(handler, scope ? { scope } : {});
      return (request: Request) => serve(request, ctx);
    },
  };
}

const token = (scope = 'spaces:read spaces:create') =>
  issuer.sign(API, { scope });

const postRequest = async (
  body: BodyInit | null,
  headers: Record<string, string> = {},
  scope?: string,
) =>
  new Request(`${API}/operations`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${await token(scope)}`,
      'content-type': 'application/json',
      ...headers,
    },
    body,
    // Node's fetch needs this for a stream body.
    ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
  } as RequestInit);

describe('the exported POST handler', () => {
  it('has a required second argument, as Next checks for route files at build time', () => {
    type Second = Parameters<
      ReturnType<ReturnType<typeof createApiV2>['route']['post']>
    >[1];
    const required: undefined extends Second ? false : true = true;
    expect(required).toBe(true);
  });
});

describe('a scope per route', () => {
  it('a token without the route scope gets 403 insufficient_scope; the handler never runs', async () => {
    const handler = vi.fn(async () => ({ ok: true, body: {} } as const));
    const r = await setup().post(handler)(
      await postRequest('{}', {}, 'spaces:read'),
    );
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: 'insufficient_scope' });
    expect(r.headers.get('www-authenticate')).toContain('insufficient_scope');
    expect(handler).not.toHaveBeenCalled();
  });

  it('the scope lowered out of the grant ceiling: 403 scope_not_allowed', async () => {
    const handler = vi.fn(async () => ({ ok: true, body: {} } as const));
    const r = await setup({ ceiling: ['spaces:read'] }).post(handler)(
      await postRequest('{}'),
    );
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: 'scope_not_allowed' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('the resource no longer accepting the scope: 403 scope_not_allowed', async () => {
    const handler = vi.fn(async () => ({ ok: true, body: {} } as const));
    const r = await setup({ resourceScopes: ['spaces:read'] }).post(handler)(
      await postRequest('{}'),
    );
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: 'scope_not_allowed' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('a GET with its own scope is held to it; the default stays spaces:read', async () => {
    const s = setup();
    const req = async (scope: string) =>
      new Request(`${API}/operations/x`, {
        headers: { authorization: `Bearer ${await token(scope)}` },
      });
    const handler = async () => ({ ok: true, body: { ok: 1 } } as const);
    expect(
      (await s.get(handler, 'spaces:create')(await req('spaces:read'))).status,
    ).toBe(403);
    expect(
      (await s.get(handler, 'spaces:create')(await req('spaces:create')))
        .status,
    ).toBe(200);
    expect((await s.get(handler)(await req('spaces:read'))).status).toBe(200);
  });

  it('404 with no API resource, before the body is read', async () => {
    const handler = vi.fn(async () => ({ ok: true, body: {} } as const));
    const r = await setup({ resources: [] }).post(handler)(
      await postRequest('not json'),
    );
    expect(r.status).toBe(404);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('the JSON body', () => {
  it('reaches the handler parsed, with the approval base; the status is passed through', async () => {
    let seen: ApiV2Context | undefined;
    const r = await setup().post(async (c) => {
      seen = c;
      return { ok: true, status: 201, body: { id: 'op' } };
    })(await postRequest(JSON.stringify({ type: 'space.create', input: {} })));
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ id: 'op' });
    expect(seen?.body).toEqual({ type: 'space.create', input: {} });
    expect(seen?.approvalBase).toBe(TEST_ISSUER);
    expect(seen?.channel.slug).toBe('argonauts');
    expect(r.headers.get('cache-control')).toBe('private, no-store');
  });

  it('a GET gets no body', async () => {
    let seen: ApiV2Context | undefined;
    await setup().get(async (c) => {
      seen = c;
      return { ok: true, body: {} };
    })(
      new Request(`${API}/spaces`, {
        headers: { authorization: `Bearer ${await token('spaces:read')}` },
      }),
    );
    expect(seen && 'body' in seen).toBe(false);
  });

  it('415 for another content type', async () => {
    const handler = vi.fn(async () => ({ ok: true, body: {} } as const));
    const r = await setup().post(handler)(
      await postRequest('a=1', { 'content-type': 'text/plain' }),
    );
    expect(r.status).toBe(415);
    expect(await r.json()).toMatchObject({ code: 'unsupported_media_type' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('accepts a charset parameter', async () => {
    const r = await setup().post(async () => ({ ok: true, body: {} }))(
      await postRequest('{}', {
        'content-type': 'application/json; charset=utf-8',
      }),
    );
    expect(r.status).toBe(200);
  });

  it('400 invalid_body for malformed JSON or an empty body', async () => {
    for (const body of ['{"type":', '', '￾']) {
      const handler = vi.fn(async () => ({ ok: true, body: {} } as const));
      const r = await setup().post(handler)(await postRequest(body));
      expect(r.status).toBe(400);
      expect(await r.json()).toMatchObject({ code: 'invalid_body' });
      expect(handler).not.toHaveBeenCalled();
    }
  });

  it('413 for a declared length over the limit, and for a stream that runs past it', async () => {
    const big = JSON.stringify({ x: 'a'.repeat(MAX_BODY_BYTES) });
    const handler = vi.fn(async () => ({ ok: true, body: {} } as const));
    const declared = await setup().post(handler)(
      await postRequest(big, { 'content-length': String(big.length) }),
    );
    expect(declared.status).toBe(413);
    expect(await declared.json()).toMatchObject({ code: 'body_too_large' });

    const chunk = new TextEncoder().encode('a'.repeat(4096));
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        if (sent > 10) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const streamed = await setup().post(handler)(await postRequest(stream));
    expect(streamed.status).toBe(413);
    expect(handler).not.toHaveBeenCalled();
  });

  it('a refusal with retryAfterSeconds gets a Retry-After header', async () => {
    const r = await setup().post(async () => ({
      ok: false,
      status: 429,
      error: 'Too many requests',
      code: 'rate_limited',
      retryAfterSeconds: 42,
    }))(await postRequest('{}'));
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBe('42');
    expect(await r.json()).toEqual({
      error: 'Too many requests',
      code: 'rate_limited',
    });
  });
});

describe('the client id in the token', () => {
  it('is the app the handler sees', async () => {
    let seen: ApiV2Context | undefined;
    await setup().post(async (c) => {
      seen = c;
      return { ok: true, body: {} };
    })(await postRequest('{}'));
    expect(seen?.caller.via?.clientId).toBe(TEST_CLIENT);
  });
});
