import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { verify, evict, resolveAccess } = vi.hoisted(() => ({
  verify: vi.fn(),
  evict: vi.fn(),
  resolveAccess: vi.fn(),
}));

vi.mock('@hypha-platform/feature-flags', () => ({
  getEnableHumanChat: async () => true,
}));
vi.mock('@hypha-platform/core/server', () => ({
  requestMatrixEnvironment: () => 'test',
  evictStaleLivekitParticipants: evict,
  checkSpaceAccessForSpace: vi.fn(),
  findSpaceHostFieldsBySlug: vi.fn(async () => null),
}));
vi.mock('@hypha-platform/storage-postgres', () => ({ db: {} }));
vi.mock('../../../app/api/matrix/room-call-permissions/_lib', () => ({
  CALL_EVENT_TYPES: [],
  matrixRequest: vi.fn(),
  resolveAdminMatrixAccessToken: vi.fn(),
  resolveMatrixAccessToken: resolveAccess,
  verifyPrivyToken: verify,
}));
// next-intl cannot load under vitest; the white-label paths never call it.
vi.mock('@hypha-platform/i18n', () => ({
  middleware: () => new Response(null),
  routing: { locales: ['en', 'pt'], defaultLocale: 'en' },
}));

import {
  WHITE_LABEL_HOST_CONFIG_ENV,
  WL_CALLS_HEADER,
  WL_SPACE_HEADER,
  apiRequestHeaders,
  isApiCallAllowed,
  isApiReadAllowed,
  apiAllowlistFor,
  parseCalls,
  parseWhiteLabelHostConfig,
  resolve,
  stripWhiteLabelHeaders,
  type ResolveOptions,
  type WhiteLabelConfig,
  type WhiteLabelHostClientRecord,
} from '..';
import { CALLS_KILL_ENV, isCallsKilled, isHostCallsOn } from '../calls';
import { middleware } from '../../../middleware';
import { POST as rejoin } from '../../../app/api/matrix/livekit/rejoin/route';
import { POST as roomCallPermissions } from '../../../app/api/matrix/room-call-permissions/route';

const AUTH = { privyClientId: 'client-abc123', cookieDomain: 'a.example.test' };
const REJOIN = '/api/matrix/livekit/rejoin';
const PERMISSIONS = '/api/matrix/room-call-permissions';
const ROOM = '!abcDEF123:matrix.example.test';

const OPTIONS: ResolveOptions = {
  locales: ['en', 'pt'],
  defaultLocale: 'en',
  method: 'POST',
};

function configWith(
  client: Partial<WhiteLabelHostClientRecord>,
  login = true,
): WhiteLabelConfig {
  return {
    clients: [],
    hostClients: [
      {
        id: 'client-a',
        ...client,
        hosts: [
          {
            host: 'a.example.test',
            spaceSlug: 'space-a',
            ...(login ? { authConfig: AUTH } : {}),
          },
        ],
      },
    ],
    mainHosts: ['app.example.test'],
  };
}

describe('calls in a host client record', () => {
  it('only the boolean true turns it on; absent is not set', () => {
    expect(parseCalls(undefined)).toEqual({});
    expect(parseCalls(true)).toEqual({ calls: true });
    for (const value of [false, 'true', 'on', 1, null, {}, []]) {
      expect(parseCalls(value), String(value)).toEqual({ calls: false });
    }
  });

  it('is read from the host configuration', () => {
    const [on, off, unset] = parseWhiteLabelHostConfig(
      JSON.stringify([
        {
          id: 'on',
          calls: true,
          hosts: [{ host: 'on.example.test', space: 's' }],
        },
        {
          id: 'off',
          calls: 'yes',
          hosts: [{ host: 'off.example.test', space: 's' }],
        },
        { id: 'unset', hosts: [{ host: 'unset.example.test', space: 's' }] },
      ]),
    );
    expect(on?.calls).toBe(true);
    expect(off?.calls).toBe(false);
    expect(unset?.calls).toBeUndefined();
  });
});

describe('the call allowlist entries', () => {
  it('a host with login whose client turned calls on may POST them', () => {
    for (const path of [REJOIN, PERMISSIONS]) {
      expect(
        resolve('a.example.test', path, configWith({ calls: true }), OPTIONS),
        path,
      ).toEqual({ kind: 'api-allow', spaceSlug: 'space-a', calls: true });
    }
  });

  it('refused (404) where the switch is off or unset', () => {
    for (const client of [{}, { calls: false }, { agentReplies: true }]) {
      for (const path of [REJOIN, PERMISSIONS]) {
        expect(
          resolve('a.example.test', path, configWith(client), OPTIONS),
          path,
        ).toEqual({ kind: 'not-found', reason: 'api-not-allowed' });
      }
    }
  });

  it('refused on a host without login, even with the switch on', () => {
    for (const path of [REJOIN, PERMISSIONS]) {
      expect(
        resolve(
          'a.example.test',
          path,
          configWith({ calls: true }, false),
          OPTIONS,
        ),
      ).toEqual({ kind: 'not-found', reason: 'api-not-allowed' });
    }
  });

  it('POST only, and only these paths', () => {
    const segments = ['api', 'matrix', 'livekit', 'rejoin'];
    for (const method of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE']) {
      expect(isApiCallAllowed(method, segments, true, true), method).toBe(
        false,
      );
    }
    for (const other of [
      ['api', 'matrix', 'livekit', 'rejoin', 'extra'],
      ['api', 'matrix', 'livekit'],
      ['api', 'matrix', 'room-call-permissions', 'diagnostics'],
      ['api', 'matrix', 'turn-health'],
      ['api', 'matrix', 'call-artifacts', 'upload'],
      ['api', 'matrix', 'agent-reply'],
    ]) {
      expect(isApiCallAllowed('POST', other, true, true), other.join('/')).toBe(
        false,
      );
    }
  });

  it('turning calls on opens nothing else: no recording, no diagnostics', () => {
    const on = configWith({ calls: true });
    for (const path of [
      '/api/matrix/call-artifacts/upload',
      '/api/matrix/room-call-permissions/diagnostics',
      '/api/matrix/turn-health',
      '/api/matrix/agent-reply',
    ]) {
      expect(resolve('a.example.test', path, on, OPTIONS).kind, path).toBe(
        'not-found',
      );
    }
  });

  it('pages of the host carry the value (login only)', () => {
    const page = { ...OPTIONS, method: 'GET' };
    const calls = (config: WhiteLabelConfig) => {
      const decision = resolve('a.example.test', '/overview', config, page);
      return decision.kind === 'rewrite' && decision.mode === 'host'
        ? decision.calls
        : undefined;
    };
    expect(calls(configWith({ calls: true }))).toBe(true);
    expect(calls(configWith({}))).toBe(false);
    expect(calls(configWith({ calls: true }, false))).toBe(false);
  });
});

describe('the room lookups by room id (every host with login)', () => {
  const read = (segments: string[], login = true, method = 'GET') =>
    isApiReadAllowed(method, segments, 'space-a', apiAllowlistFor(login));

  it('reads the Space and the signal of a room', () => {
    for (const room of [
      ROOM,
      '!abc:matrix.example.test:8448',
      // Room version 12: no server name.
      '!AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde',
    ]) {
      expect(read(['api', 'v1', 'matrix', 'rooms', room, 'space']), room).toBe(
        true,
      );
      expect(read(['api', 'v1', 'matrix', 'rooms', room, 'signal']), room).toBe(
        true,
      );
    }
  });

  it('only a room id: other shapes and other routes stay refused', () => {
    for (const room of [
      'abc:matrix.example.test',
      '#alias:matrix.example.test',
      '@person:matrix.example.test',
      '!',
      '!abc:',
      '!abc:matrix.example.test:port',
      '!a b:matrix.example.test',
      `!${'a'.repeat(260)}`,
    ]) {
      expect(read(['api', 'v1', 'matrix', 'rooms', room, 'space']), room).toBe(
        false,
      );
    }
    expect(read(['api', 'v1', 'matrix', 'rooms', ROOM])).toBe(false);
    expect(read(['api', 'v1', 'matrix', 'rooms', ROOM, 'members'])).toBe(false);
  });

  it('not on a host without login, and reads only', () => {
    const segments = ['api', 'v1', 'matrix', 'rooms', ROOM, 'space'];
    expect(read(segments, false)).toBe(false);
    for (const method of ['POST', 'PUT', 'DELETE']) {
      expect(read(segments, true, method), method).toBe(false);
    }
  });

  it('a room id in the path reaches the route through the resolver', () => {
    const path = `/api/v1/matrix/rooms/${encodeURIComponent(ROOM)}/space`;
    expect(
      resolve('a.example.test', path, configWith({}), {
        ...OPTIONS,
        method: 'GET',
      }),
    ).toEqual({ kind: 'api-allow', spaceSlug: 'space-a' });
  });
});

describe('the switch on a request', () => {
  it('API headers carry it only for a mapped host with the switch on', () => {
    const inbound = new Headers({
      [WL_CALLS_HEADER]: 'on',
      [WL_SPACE_HEADER]: 'forged',
    });
    const main = apiRequestHeaders(inbound);
    expect(main.get(WL_CALLS_HEADER)).toBeNull();
    expect(main.get(WL_SPACE_HEADER)).toBeNull();
    expect(apiRequestHeaders(inbound, 'space-a').get(WL_CALLS_HEADER)).toBe(
      null,
    );
    expect(
      apiRequestHeaders(inbound, 'space-a', { calls: true }).get(
        WL_CALLS_HEADER,
      ),
    ).toBe('on');
    expect(stripWhiteLabelHeaders(inbound).get(WL_CALLS_HEADER)).toBeNull();
  });

  it('the kill switch turns every host off; only `off` does', () => {
    const on = new Headers({ [WL_CALLS_HEADER]: 'on' });
    expect(isHostCallsOn(on, {})).toBe(true);
    expect(isHostCallsOn(on, { [CALLS_KILL_ENV]: 'off' })).toBe(false);
    expect(isHostCallsOn(on, { [CALLS_KILL_ENV]: ' OFF ' })).toBe(false);
    for (const value of ['', 'on', 'false', '0']) {
      expect(isCallsKilled({ [CALLS_KILL_ENV]: value })).toBe(false);
    }
    expect(isHostCallsOn(new Headers(), {})).toBe(false);
    expect(isHostCallsOn(new Headers({ [WL_CALLS_HEADER]: '1' }), {})).toBe(
      false,
    );
  });
});

describe('middleware passes the switch on', () => {
  const forwarded = (response: Response, name: string): string | null =>
    response.headers.get(`x-middleware-request-${name}`);
  const hostConfig = (calls?: boolean) =>
    JSON.stringify([
      {
        id: 'client-a',
        ...(calls === undefined ? {} : { calls }),
        hosts: [{ host: 'a.example.test', space: 'space-a', authConfig: AUTH }],
      },
    ]);
  const call = (
    path: string,
    method: string,
    headers?: Record<string, string>,
  ) =>
    middleware(
      new NextRequest(new URL(path, 'https://a.example.test'), {
        method,
        headers: { host: 'a.example.test', ...headers },
      }),
    );

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('switch on: the POSTs run with the header; pages carry it too', () => {
    vi.stubEnv(WHITE_LABEL_HOST_CONFIG_ENV, hostConfig(true));
    for (const path of [REJOIN, PERMISSIONS]) {
      const api = call(path, 'POST');
      expect(api.status, path).toBe(200);
      expect(forwarded(api, WL_CALLS_HEADER), path).toBe('on');
      expect(forwarded(api, WL_SPACE_HEADER), path).toBe('space-a');
    }
    expect(forwarded(call('/overview', 'GET'), WL_CALLS_HEADER)).toBe('on');
  });

  it('switch off: the POSTs are a 404, and a forged header reaches nothing', () => {
    vi.stubEnv(WHITE_LABEL_HOST_CONFIG_ENV, hostConfig());
    const forged = { [WL_CALLS_HEADER]: 'on' };
    for (const path of [REJOIN, PERMISSIONS]) {
      expect(call(path, 'POST', forged).status, path).toBe(404);
    }
    const page = call('/overview', 'GET', forged);
    expect(forwarded(page, WL_CALLS_HEADER)).toBeNull();
    const lookup = call(
      `/api/v1/matrix/rooms/${encodeURIComponent(ROOM)}/space`,
      'GET',
      forged,
    );
    expect(forwarded(lookup, WL_CALLS_HEADER)).toBeNull();
  });
});

describe('the call routes on a host', () => {
  const post = (
    handler: (request: NextRequest) => Promise<Response>,
    path: string,
    headers: Record<string, string>,
    body: Record<string, string> = { roomId: ROOM, spaceSlug: 'space-a' },
  ) =>
    handler(
      new NextRequest(`https://x.example${path}`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer t',
          'x-correlation-id': 'correlation-1',
          ...headers,
        },
        body: JSON.stringify(body),
      }),
    );
  const HOST_ON = { [WL_SPACE_HEADER]: 'space-a', [WL_CALLS_HEADER]: 'on' };

  beforeEach(() => {
    vi.stubEnv(CALLS_KILL_ENV, '');
    verify.mockReset().mockResolvedValue('privy-user');
    resolveAccess.mockReset().mockResolvedValue({ userId: '@me:x' });
    evict.mockReset().mockResolvedValue({ ok: true, evictedCount: 0 });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('switch off: both refused before auth', async () => {
    const host = { [WL_SPACE_HEADER]: 'space-a' };
    expect((await post(rejoin, REJOIN, host)).status).toBe(404);
    expect((await post(roomCallPermissions, PERMISSIONS, host)).status).toBe(
      404,
    );
    expect(verify).not.toHaveBeenCalled();
    expect(evict).not.toHaveBeenCalled();
  });

  it('kill switch: refused even where the client turned calls on', async () => {
    vi.stubEnv(CALLS_KILL_ENV, 'off');
    expect((await post(rejoin, REJOIN, HOST_ON)).status).toBe(404);
    expect((await post(roomCallPermissions, PERMISSIONS, HOST_ON)).status).toBe(
      404,
    );
    expect(verify).not.toHaveBeenCalled();
  });

  it('switch on: rejoin answered', async () => {
    const res = await post(rejoin, REJOIN, HOST_ON);
    expect(res.status).toBe(200);
    expect(evict).toHaveBeenCalledTimes(1);
  });

  it('room permissions: another Space than the host’s is refused', async () => {
    const res = await post(roomCallPermissions, PERMISSIONS, HOST_ON, {
      roomId: ROOM,
      spaceSlug: 'other-space',
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Space/room mismatch' });
  });

  it('the main app never reads the switch', async () => {
    for (const value of ['', 'off']) {
      vi.stubEnv(CALLS_KILL_ENV, value);
      expect((await post(rejoin, REJOIN, {})).status, value).toBe(200);
    }
    expect(evict).toHaveBeenCalledTimes(2);
    // Any Space in the body: the Space check below runs as before.
    const res = await post(
      roomCallPermissions,
      PERMISSIONS,
      {},
      {
        roomId: ROOM,
        spaceSlug: 'other-space',
      },
    );
    expect(res.status).toBe(404);
    expect(verify).toHaveBeenCalled();
  });
});
