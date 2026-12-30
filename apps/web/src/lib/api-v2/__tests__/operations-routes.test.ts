import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TEST_ISSUER,
  TEST_PERSON,
  createTestIssuer,
} from '../../__tests__/test-issuer';

/**
 * Route contract for the operation routes (#3010): each route file, as Next loads it, goes
 * through the one helper with the `spaces:create` scope, and hands the body, the
 * `Idempotency-Key`, the person, the channel and the approval base to its core builder. Builders
 * are faked here; their behaviour is tested in core.
 */

const ORIGIN = 'https://app.example.com';
const API = `${ORIGIN}/api/v2`;
const CHANNEL_ID = '44444444-4444-4444-8444-444444444444';

const state = vi.hoisted(() => ({
  keys: undefined as unknown,
  ceiling: ['spaces:read', 'spaces:create', 'offline_access'],
  resources: [] as string[],
}));

const CONFIRM_DEPS = vi.hoisted(() => ({ sentinel: 'confirm-deps' }));
const builders = vi.hoisted(() => ({
  buildPrepareOperationV2: vi.fn(),
  buildOperationV2: vi.fn(),
  buildCheckOperationV2: vi.fn(),
}));

vi.mock('@hypha-platform/core/server', async () => ({
  ...(await import(
    '../../../../../../packages/core/src/api-v2/response-headers'
  )),
  SPACES_CREATE_SCOPE: 'spaces:create',
  ...builders,
}));

vi.mock('../wiring', async () => {
  const { createApiV2 } = await import('../request-handler');
  const { loadApiV2Config } = await import('../config');
  const deps = {
    getConfig: () =>
      loadApiV2Config({
        enabled: true,
        issuer: TEST_ISSUER,
        resources: state.resources,
        allowedPersonIds: new Set([TEST_PERSON]),
        scopesForResource: () => [
          'spaces:read',
          'agreements:vote',
          'spaces:create',
          'offline_access',
        ],
      }),
    resourceEnabled: async () => true,
    resolve: async (claims: { scopes: string[]; clientId: string }) => ({
      ok: true,
      caller: {
        kind: 'user',
        identity: { sub: TEST_PERSON },
        address: '0x1',
        via: {
          clientId: claims.clientId,
          scopes: claims.scopes,
          spaceGrants: null,
        },
      },
    }),
    resolveChannel: async () => ({
      ok: true,
      channelId: CHANNEL_ID,
      slug: 'argonauts',
      ceiling: state.ceiling,
      publishVotesOnChain: true,
    }),
    bindPerson: async (caller: {
      identity: object;
      address: string;
      via: unknown;
    }) => ({
      ok: true,
      caller: {
        kind: 'user',
        person: { ...caller.identity, id: 9 },
        address: caller.address,
        via: caller.via,
      },
    }),
    log: () => undefined,
    get keys() {
      return state.keys;
    },
  };
  return {
    apiV2Route: createApiV2(deps as never).route,
    operationPrepareLimiter: { take: async () => ({ ok: true }) },
    operationConfirmDeps: CONFIRM_DEPS,
  };
});

let issuer: Awaited<ReturnType<typeof createTestIssuer>>;
beforeAll(async () => {
  issuer = await createTestIssuer();
  state.keys = issuer.keys;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
beforeEach(() => {
  state.ceiling = ['spaces:read', 'spaces:create', 'offline_access'];
  state.resources = [API];
  for (const fn of Object.values(builders)) {
    fn.mockReset();
    fn.mockResolvedValue({ ok: true, body: { sentinel: 'op-body' } });
  }
});

const ROUTES_DIR = resolve(__dirname, '../../../app/api/v2');
type Handler = (
  req: Request,
  ctx: { params: Promise<unknown> },
) => Promise<Response>;

async function prepareRoute() {
  return (
    (await import(
      /* @vite-ignore */ resolve(ROUTES_DIR, 'operations/route.ts')
    )) as { POST: Handler }
  ).POST;
}
async function statusRoute() {
  return (
    (await import(
      /* @vite-ignore */ resolve(
        ROUTES_DIR,
        'operations/[operationId]/route.ts',
      )
    )) as { GET: Handler }
  ).GET;
}

async function check(
  id: string,
  { scope = 'spaces:read spaces:create', init = {} as RequestInit } = {},
) {
  const { POST } = (await import(
    /* @vite-ignore */ resolve(
      ROUTES_DIR,
      'operations/[operationId]/check/route.ts',
    )
  )) as { POST: Handler };
  return POST(
    new Request(`${API}/operations/${id}/check`, {
      method: 'POST',
      ...init,
      headers: { authorization: `Bearer ${await issuer.sign(API, { scope })}` },
    }),
    { params: Promise.resolve({ operationId: id }) },
  );
}

const CALLER = expect.objectContaining({
  kind: 'user',
  person: expect.objectContaining({ id: 9 }),
});

const body = { type: 'space.create', input: { title: 'Tidepool' } };

async function prepare(
  scope = 'spaces:read spaces:create',
  headers: Record<string, string> = { 'idempotency-key': 'key-1' },
) {
  const POST = await prepareRoute();
  return POST(
    new Request(`${API}/operations`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${await issuer.sign(API, { scope })}`,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) },
  );
}

async function status(id: string, scope = 'spaces:read spaces:create') {
  const GET = await statusRoute();
  return GET(
    new Request(`${API}/operations/${id}`, {
      headers: { authorization: `Bearer ${await issuer.sign(API, { scope })}` },
    }),
    { params: Promise.resolve({ operationId: id }) },
  );
}

describe('POST /operations', () => {
  it('passes the body, the Idempotency-Key, the person, the channel and the approval base', async () => {
    builders.buildPrepareOperationV2.mockResolvedValue({
      ok: true,
      status: 201,
      body: { sentinel: 'created' },
    });
    const r = await prepare();
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ sentinel: 'created' });
    expect(r.headers.get('cache-control')).toBe('private, no-store');
    expect(builders.buildPrepareOperationV2).toHaveBeenCalledWith(
      { body, idempotencyKey: 'key-1' },
      CALLER,
      { id: CHANNEL_ID, slug: 'argonauts' },
      expect.objectContaining({
        approvalBase: TEST_ISSUER,
        rateLimiter: expect.anything(),
      }),
    );
  });

  it('a missing key reaches the builder as null (it answers 400)', async () => {
    await prepare('spaces:read spaces:create', {});
    expect(builders.buildPrepareOperationV2.mock.calls[0]![0]).toEqual({
      body,
      idempotencyKey: null,
    });
  });

  it('403 insufficient_scope without spaces:create', async () => {
    const r = await prepare('spaces:read');
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: 'insufficient_scope' });
    expect(builders.buildPrepareOperationV2).not.toHaveBeenCalled();
  });

  it('403 scope_not_allowed once the ceiling was lowered', async () => {
    state.ceiling = ['spaces:read', 'offline_access'];
    const r = await prepare();
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: 'scope_not_allowed' });
    expect(builders.buildPrepareOperationV2).not.toHaveBeenCalled();
  });

  it('404 with no /api/v2 resource configured', async () => {
    state.resources = [];
    const r = await prepare();
    expect(r.status).toBe(404);
    expect(builders.buildPrepareOperationV2).not.toHaveBeenCalled();
  });

  it("a builder's 409 is passed on with its code", async () => {
    builders.buildPrepareOperationV2.mockResolvedValue({
      ok: false,
      status: 409,
      error: 'Idempotency key reused',
      code: 'idempotency_conflict',
    });
    const r = await prepare();
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ code: 'idempotency_conflict' });
  });
});

describe('GET /operations/{operationId}', () => {
  it('passes the id, the person, the channel and the approval base, and nothing that writes', async () => {
    const r = await status('op_x');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ sentinel: 'op-body' });
    expect(builders.buildOperationV2).toHaveBeenCalledWith(
      { operationId: 'op_x' },
      CALLER,
      { id: CHANNEL_ID, slug: 'argonauts' },
      { approvalBase: TEST_ISSUER },
    );
    expect(builders.buildCheckOperationV2).not.toHaveBeenCalled();
  });

  it('403 insufficient_scope without spaces:create', async () => {
    const r = await status('op_x', 'spaces:read');
    expect(r.status).toBe(403);
    expect(builders.buildOperationV2).not.toHaveBeenCalled();
  });

  it('404 with no /api/v2 resource configured', async () => {
    state.resources = [];
    expect((await status('op_x')).status).toBe(404);
  });
});

describe('POST /operations/{operationId}/check', () => {
  it('needs no body, and passes the id, the person, the channel and the confirm', async () => {
    for (const init of [{}, { body: 'not json' }]) {
      const r = await check('op_x', { init });
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ sentinel: 'op-body' });
      expect(r.headers.get('cache-control')).toBe('private, no-store');
      expect(builders.buildCheckOperationV2).toHaveBeenLastCalledWith(
        { operationId: 'op_x' },
        CALLER,
        { id: CHANNEL_ID, slug: 'argonauts' },
        { approvalBase: TEST_ISSUER, confirm: CONFIRM_DEPS },
      );
    }
  });

  it('403 insufficient_scope without spaces:create', async () => {
    expect((await check('op_x', { scope: 'spaces:read' })).status).toBe(403);
    expect(builders.buildCheckOperationV2).not.toHaveBeenCalled();
  });
});

describe('operation route files cannot bypass the helper', () => {
  it.each([
    ['operations/route.ts', /export const POST = apiV2Route\.post\b/],
    ['operations/[operationId]/route.ts', /export const GET = apiV2Route\b/],
    [
      'operations/[operationId]/check/route.ts',
      /export const POST = apiV2Route\.post\b/,
    ],
  ])(
    '%s exports through apiV2Route only, with spaces:create',
    (file, pattern) => {
      const source = readFileSync(resolve(ROUTES_DIR, file), 'utf8');
      expect(source).toMatch(pattern);
      expect(source).toMatch(/scope: SPACES_CREATE_SCOPE/);
      expect(source).not.toMatch(
        /export\s+(async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/,
      );
      expect(source).not.toMatch(
        /NextResponse|new Response\(|Response\.json\(/,
      );
      expect(source).toMatch(/runtime\s*=\s*'nodejs'/);
    },
  );
});
