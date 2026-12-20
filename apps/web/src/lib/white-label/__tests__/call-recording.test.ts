import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { verify, findSpace, checkAccess, ingest, selected } = vi.hoisted(() => ({
  verify: vi.fn(),
  findSpace: vi.fn(),
  checkAccess: vi.fn(),
  ingest: vi.fn(),
  /** Rows of the handler's own room lookup (no Space found by slug). */
  selected: { rows: [] as Record<string, unknown>[] },
}));

vi.mock('@hypha-platform/feature-flags', () => ({
  getEnableHumanChat: async () => true,
}));
vi.mock('@hypha-platform/core/server', () => ({
  requestMatrixEnvironment: () => 'test',
  checkSpaceAccessForSpace: checkAccess,
  computeCallRecordingDurationSeconds: () => null,
  enqueueSignalEvaluationFromMemory: vi.fn(async () => {}),
  findSpaceHostFieldsBySlug: findSpace,
  getSpaceCallRecordingBySessionId: async () => null,
  ingestSpaceCallArtifacts: ingest,
  isTrustedCallRecordingMediaUrl: () => false,
  objectStorageUriMatchesKey: () => false,
  verifyCallRecordingMediaAccessible: async () => false,
}));
vi.mock('@hypha-platform/storage-postgres', () => {
  const query = {
    from: () => query,
    leftJoin: () => query,
    where: () => query,
    limit: async () => selected.rows,
  };
  return { db: { select: () => query }, coherences: {}, spaces: {} };
});
vi.mock('drizzle-orm', () => ({
  and: () => null,
  eq: () => null,
  or: () => null,
}));
vi.mock('../../../app/api/matrix/room-call-permissions/_lib', () => ({
  resolveMatrixAccessToken: vi.fn(),
  verifyMatrixMediaUriAccessible: vi.fn(),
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
  WL_CALL_RECORDING_HEADER,
  WL_SPACE_HEADER,
  apiRequestHeaders,
  isApiCallRecordingAllowed,
  parseCallRecording,
  parseWhiteLabelHostConfig,
  resolve,
  stripWhiteLabelHeaders,
  type ResolveOptions,
  type WhiteLabelConfig,
  type WhiteLabelHostClientRecord,
} from '..';
import {
  CALLS_KILL_ENV,
  CALL_RECORDING_KILL_ENV,
  isHostCallRecordingOn,
  isHostCallsOn,
} from '../calls';
import { middleware } from '../../../middleware';
import { POST as upload } from '../../../app/api/matrix/call-artifacts/upload/route';

const AUTH = { privyClientId: 'client-abc123', cookieDomain: 'a.example.test' };
const UPLOAD = '/api/matrix/call-artifacts/upload';
const REJOIN = '/api/matrix/livekit/rejoin';
const ROOM = '!abcDEF123:matrix.example.test';
const ON = { calls: true, callRecording: true };
const REFUSED = { kind: 'not-found', reason: 'api-not-allowed' };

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

describe('callRecording in a host client record', () => {
  it('only the boolean true turns it on; absent is not set', () => {
    expect(parseCallRecording(undefined)).toEqual({});
    expect(parseCallRecording(true)).toEqual({ callRecording: true });
    for (const value of [false, 'true', 'on', 1, null, {}, []]) {
      expect(parseCallRecording(value), String(value)).toEqual({
        callRecording: false,
      });
    }
  });

  it('is read from the host configuration', () => {
    const [on, off, unset] = parseWhiteLabelHostConfig(
      JSON.stringify([
        {
          id: 'on',
          callRecording: true,
          hosts: [{ host: 'on.example.test', space: 's' }],
        },
        {
          id: 'off',
          callRecording: 'yes',
          hosts: [{ host: 'off.example.test', space: 's' }],
        },
        {
          id: 'unset',
          calls: true,
          hosts: [{ host: 'unset.example.test', space: 's' }],
        },
      ]),
    );
    expect(on?.callRecording).toBe(true);
    expect(off?.callRecording).toBe(false);
    expect(unset?.callRecording).toBeUndefined();
  });
});

describe('the recording allowlist entry', () => {
  it('a host with login and both switches on may POST it', () => {
    expect(resolve('a.example.test', UPLOAD, configWith(ON), OPTIONS)).toEqual({
      kind: 'api-allow',
      spaceSlug: 'space-a',
      calls: true,
      callRecording: true,
    });
  });

  it('refused (404) without the switch, without calls and without login', () => {
    for (const client of [
      {},
      { calls: true },
      { calls: true, callRecording: false },
      { callRecording: true },
      { calls: false, callRecording: true },
    ]) {
      expect(
        resolve('a.example.test', UPLOAD, configWith(client), OPTIONS),
        JSON.stringify(client),
      ).toEqual(REFUSED);
    }
    expect(
      resolve('a.example.test', UPLOAD, configWith(ON, false), OPTIONS),
    ).toEqual(REFUSED);
  });

  it('POST only, and only this path', () => {
    const segments = ['api', 'matrix', 'call-artifacts', 'upload'];
    for (const method of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE']) {
      expect(
        isApiCallRecordingAllowed(method, segments, true, true, true),
        method,
      ).toBe(false);
    }
    for (const other of [
      ['api', 'matrix', 'call-artifacts'],
      ['api', 'matrix', 'call-artifacts', 'upload', 'extra'],
      ['api', 'matrix', 'turn-health'],
      ['api', 'v1', 'spaces', 'space-a', 'call-artifacts'],
    ]) {
      expect(
        isApiCallRecordingAllowed('POST', other, true, true, true),
        other.join('/'),
      ).toBe(false);
    }
  });

  it('pages of the host carry the value only where calls are on too', () => {
    const recording = (config: WhiteLabelConfig) => {
      const decision = resolve('a.example.test', '/overview', config, {
        ...OPTIONS,
        method: 'GET',
      });
      return decision.kind === 'rewrite' && decision.mode === 'host'
        ? decision.callRecording
        : undefined;
    };
    expect(recording(configWith(ON))).toBe(true);
    expect(recording(configWith({ calls: true }))).toBe(false);
    expect(recording(configWith({ callRecording: true }))).toBe(false);
    expect(recording(configWith(ON, false))).toBe(false);
  });
});

describe('the switch on a request', () => {
  const on = new Headers({
    [WL_CALLS_HEADER]: 'on',
    [WL_CALL_RECORDING_HEADER]: 'on',
  });

  it('API headers carry it only for a mapped host with the switch on', () => {
    expect(apiRequestHeaders(on).get(WL_CALL_RECORDING_HEADER)).toBeNull();
    expect(
      apiRequestHeaders(on, 'space-a', { calls: true }).get(
        WL_CALL_RECORDING_HEADER,
      ),
    ).toBeNull();
    expect(
      apiRequestHeaders(on, 'space-a', ON).get(WL_CALL_RECORDING_HEADER),
    ).toBe('on');
    expect(stripWhiteLabelHeaders(on).get(WL_CALL_RECORDING_HEADER)).toBeNull();
  });

  it('needs calls on; the header alone is not enough', () => {
    expect(isHostCallRecordingOn(on, {})).toBe(true);
    expect(
      isHostCallRecordingOn(
        new Headers({ [WL_CALL_RECORDING_HEADER]: 'on' }),
        {},
      ),
    ).toBe(false);
    expect(
      isHostCallRecordingOn(new Headers({ [WL_CALLS_HEADER]: 'on' }), {}),
    ).toBe(false);
  });

  it('its kill switch leaves calls on; the calls kill switch stops both', () => {
    const recordingOff = { [CALL_RECORDING_KILL_ENV]: ' OFF ' };
    expect(isHostCallRecordingOn(on, recordingOff)).toBe(false);
    expect(isHostCallsOn(on, recordingOff)).toBe(true);
    expect(isHostCallRecordingOn(on, { [CALLS_KILL_ENV]: 'off' })).toBe(false);
    for (const value of ['', 'on', 'false', '0']) {
      expect(
        isHostCallRecordingOn(on, { [CALL_RECORDING_KILL_ENV]: value }),
        value,
      ).toBe(true);
    }
  });
});

describe('middleware passes the switch on', () => {
  const forwarded = (response: Response, name: string): string | null =>
    response.headers.get(`x-middleware-request-${name}`);
  const stubHost = (client: Record<string, unknown>) =>
    vi.stubEnv(
      WHITE_LABEL_HOST_CONFIG_ENV,
      JSON.stringify([
        {
          id: 'client-a',
          ...client,
          hosts: [
            { host: 'a.example.test', space: 'space-a', authConfig: AUTH },
          ],
        },
      ]),
    );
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
  const forged = {
    [WL_CALLS_HEADER]: 'on',
    [WL_CALL_RECORDING_HEADER]: 'on',
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('switch on: the POST runs with both headers; pages carry it too', () => {
    stubHost(ON);
    const api = call(`${UPLOAD}?spaceSlug=space-a`, 'POST');
    expect(api.status).toBe(200);
    expect(forwarded(api, WL_CALLS_HEADER)).toBe('on');
    expect(forwarded(api, WL_CALL_RECORDING_HEADER)).toBe('on');
    expect(forwarded(api, WL_SPACE_HEADER)).toBe('space-a');
    expect(forwarded(call('/overview', 'GET'), WL_CALL_RECORDING_HEADER)).toBe(
      'on',
    );
  });

  it('switch off: the POST is a 404, and a forged header reaches nothing', () => {
    stubHost({ calls: true });
    expect(call(UPLOAD, 'POST', forged).status).toBe(404);
    for (const response of [
      call('/overview', 'GET', forged),
      call(REJOIN, 'POST', forged),
    ]) {
      expect(forwarded(response, WL_CALLS_HEADER)).toBe('on');
      expect(forwarded(response, WL_CALL_RECORDING_HEADER)).toBeNull();
    }
  });

  it('recording on with calls off: nothing', () => {
    stubHost({ callRecording: true });
    expect(call(UPLOAD, 'POST', forged).status).toBe(404);
    const page = call('/overview', 'GET', forged);
    expect(forwarded(page, WL_CALL_RECORDING_HEADER)).toBeNull();
  });
});

describe('the recording route', () => {
  const HOST_ON = {
    [WL_SPACE_HEADER]: 'space-a',
    [WL_CALLS_HEADER]: 'on',
    [WL_CALL_RECORDING_HEADER]: 'on',
  };
  const spaceRow = (slug: string) => ({
    id: 7,
    slug,
    title: slug,
    parentId: null,
    web3SpaceId: null,
    chatRoomId: ROOM,
  });
  const post = (headers: Record<string, string>, spaceSlug = 'space-a') => {
    const form = new FormData();
    form.set('room_id', ROOM);
    form.set('call_session_id', 'session-1');
    form.set('transcript_text', 'Hello there');
    return upload(
      new NextRequest(`https://x.example${UPLOAD}?spaceSlug=${spaceSlug}`, {
        method: 'POST',
        headers: { authorization: 'Bearer t', ...headers },
        body: form,
      }),
    );
  };

  beforeEach(() => {
    vi.stubEnv(CALLS_KILL_ENV, '');
    vi.stubEnv(CALL_RECORDING_KILL_ENV, '');
    vi.spyOn(console, 'info').mockImplementation(() => {});
    selected.rows = [];
    verify.mockReset().mockResolvedValue('privy-user');
    findSpace
      .mockReset()
      .mockImplementation(async ({ slug }: { slug: string }) => spaceRow(slug));
    checkAccess.mockReset().mockResolvedValue({ hasAccess: true });
    ingest.mockReset().mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('switch on: stores the transcript in the host’s own Space', async () => {
    const res = await post(HOST_ON);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      transcript_stored: true,
    });
    expect(ingest).toHaveBeenCalledTimes(1);
    expect(ingest.mock.calls[0]?.[0]).toMatchObject({
      spaceSlug: 'space-a',
      callSessionId: 'session-1',
    });
  });

  it('switch off, calls off or killed: refused before auth', async () => {
    const { [WL_CALL_RECORDING_HEADER]: _r, ...callsOnly } = HOST_ON;
    const { [WL_CALLS_HEADER]: _c, ...recordingOnly } = HOST_ON;
    expect((await post(callsOnly)).status).toBe(404);
    expect((await post(recordingOnly)).status).toBe(404);
    vi.stubEnv(CALL_RECORDING_KILL_ENV, 'off');
    expect((await post(HOST_ON)).status).toBe(404);
    vi.stubEnv(CALL_RECORDING_KILL_ENV, '');
    vi.stubEnv(CALLS_KILL_ENV, 'off');
    expect((await post(HOST_ON)).status).toBe(404);
    expect(verify).not.toHaveBeenCalled();
    expect(ingest).not.toHaveBeenCalled();
  });

  it('another Space than the host’s is refused', async () => {
    const res = await post(HOST_ON, 'other-space');
    expect(res.status).toBe(404);
    expect(findSpace).not.toHaveBeenCalled();
    expect(ingest).not.toHaveBeenCalled();
  });

  it('a Space found from the room must be the host’s too', async () => {
    findSpace.mockResolvedValue(null);
    selected.rows = [spaceRow('other-space')];
    expect((await post(HOST_ON)).status).toBe(404);
    expect(checkAccess).not.toHaveBeenCalled();
    expect(ingest).not.toHaveBeenCalled();
  });

  it('the main app never reads the switch and takes any Space', async () => {
    vi.stubEnv(CALL_RECORDING_KILL_ENV, 'off');
    vi.stubEnv(CALLS_KILL_ENV, 'off');
    expect((await post({}, 'other-space')).status).toBe(200);
    expect(ingest.mock.calls[0]?.[0]).toMatchObject({
      spaceSlug: 'other-space',
    });
    // No Space by that slug: the room's Space, as before.
    findSpace.mockResolvedValue(null);
    selected.rows = [spaceRow('room-space')];
    expect((await post({}, 'gone')).status).toBe(200);
    expect(ingest.mock.calls[1]?.[0]).toMatchObject({
      spaceSlug: 'room-space',
    });
  });
});
