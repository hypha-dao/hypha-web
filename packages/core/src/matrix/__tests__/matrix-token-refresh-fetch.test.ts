import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient, type MatrixClient } from 'matrix-js-sdk';
import {
  createMatrixTokenRefresher,
  createMatrixTokenRefreshFetch,
  MATRIX_TOKEN_REFRESH_COOLDOWN_MS,
  uploadWithMatrixTokenRefresh,
} from '../client/matrix-token-refresh-fetch';

type Token = { accessToken: string };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const UNKNOWN_TOKEN = { errcode: 'M_UNKNOWN_TOKEN', error: 'Unknown token' };

/** A homeserver that accepts only `new`, behind a real SDK client holding `old`. */
function setup(
  requestToken: () => Promise<Token | null>,
  rejection: unknown = UNKNOWN_TOKEN,
) {
  const sent: { path: string; token: string }[] = [];
  const homeserver = vi.fn(async (url: unknown, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    const token = new Headers(init?.headers).get('Authorization') ?? '';
    sent.push({ path, token });
    if (path.endsWith('/versions')) return json(200, { versions: ['v1.11'] });
    if (token !== 'Bearer new') return json(401, rejection);
    if (path.endsWith('/filter')) return json(200, { filter_id: 'f' });
    if (path.endsWith('/sync')) {
      // Answer the first sync; hold the next one open, as a homeserver does.
      const synced = sent.filter(
        (s) => s.path === path && s.token === token,
      ).length;
      if (synced > 1) return new Promise<Response>(() => undefined);
      return json(200, { next_batch: 's1', rooms: {} });
    }
    return json(200, { user_id: '@a:test' });
  });
  const request = vi.fn(requestToken);
  const refresher = createMatrixTokenRefresher<Token>(request);
  refresher.setCurrent({ accessToken: 'old' });
  const loggedOut = vi.fn();
  const client: MatrixClient = createClient({
    baseUrl: 'http://hs.test',
    accessToken: 'old',
    userId: '@a:test',
    fetchFn: createMatrixTokenRefreshFetch({
      replaceToken: async (token) =>
        (await refresher.replace(token))?.accessToken,
      onNewToken: (token) => client.setAccessToken(token),
      fetchImpl: homeserver as unknown as typeof fetch,
    }),
  });
  client.on('Session.logged_out' as never, loggedOut as never);
  return { client, sent, loggedOut, request, refresher };
}

const offline = () => Promise.reject<Token>(new Error('offline'));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
  vi.spyOn(Math, 'random').mockReturnValue(0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a rejected token', () => {
  it('is refreshed once for parallel requests, which are then retried', async () => {
    const { client, loggedOut, request } = setup(async () => ({
      accessToken: 'new',
    }));
    const answers = await Promise.all([
      client.whoami(),
      client.whoami(),
      client.whoami(),
    ]);
    expect(answers.every((a) => a.user_id === '@a:test')).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    expect(client.getAccessToken()).toBe('new');
    expect(loggedOut).not.toHaveBeenCalled();
  });

  it('is not sent again afterwards', async () => {
    const { client, sent } = setup(async () => ({ accessToken: 'new' }));
    await client.whoami();
    sent.length = 0;
    await client.whoami();
    expect(sent.map((s) => s.token)).toEqual(['Bearer new']);
  });

  it('reports the session logged out when there is no session to refresh', async () => {
    const { client, loggedOut } = setup(async () => null);
    await expect(client.whoami()).rejects.toMatchObject(UNKNOWN_TOKEN);
    expect(loggedOut).toHaveBeenCalledTimes(1);
  });
});

describe('a failed refresh', () => {
  it.each([
    ['fails', offline],
    ['returns the rejected token', async () => ({ accessToken: 'old' })],
  ])(
    'is not repeated for 15 s when it %s, and is no logout',
    async (_name, requestToken) => {
      const { client, loggedOut, request } = setup(requestToken);
      const parallel = await Promise.allSettled([
        client.whoami(),
        client.whoami(),
        client.whoami(),
      ]);
      expect(parallel.map((p) => p.status)).toEqual(Array(3).fill('rejected'));
      vi.advanceTimersByTime(MATRIX_TOKEN_REFRESH_COOLDOWN_MS - 1);
      await expect(client.whoami()).rejects.toThrow('token refresh failed');
      expect(request).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(1);
      await expect(client.whoami()).rejects.toThrow('token refresh failed');
      expect(request).toHaveBeenCalledTimes(2);
      expect(loggedOut).not.toHaveBeenCalled();
    },
  );

  it('keeps the cooldown for a client created during recovery', async () => {
    const { client, request, refresher } = setup(offline);
    await expect(client.whoami()).rejects.toThrow();
    refresher.setCurrent({ accessToken: 'old' });
    await expect(refresher.replace('old')).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('does not hold back a refresh the user or a timer asks for', async () => {
    const { client, request, refresher } = setup(offline);
    await expect(client.whoami()).rejects.toThrow();
    request.mockResolvedValue({ accessToken: 'new' });
    await expect(refresher.refresh()).resolves.toEqual({ accessToken: 'new' });
    await expect(client.whoami()).resolves.toEqual({ user_id: '@a:test' });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('leaves /sync running, so the same client recovers', async () => {
    const { client, sent, request, loggedOut } = setup(offline);
    await client.startClient();
    await vi.advanceTimersByTimeAsync(MATRIX_TOKEN_REFRESH_COOLDOWN_MS - 1);
    expect(request).toHaveBeenCalledTimes(1);

    request.mockResolvedValue({ accessToken: 'new' });
    await vi.advanceTimersByTimeAsync(MATRIX_TOKEN_REFRESH_COOLDOWN_MS);
    expect(request).toHaveBeenCalledTimes(2);
    expect(client.getSyncState()).toBe('SYNCING');
    expect(
      sent.some((s) => s.path.endsWith('/sync') && s.token === 'Bearer new'),
    ).toBe(true);
    expect(loggedOut).not.toHaveBeenCalled();
    client.stopClient();
  });
});

describe('a 401 without M_UNKNOWN_TOKEN', () => {
  const plain = { errcode: 'M_UNAUTHORIZED', error: 'No' };

  it('also refreshes the token and retries', async () => {
    const { client, request } = setup(
      async () => ({ accessToken: 'new' }),
      plain,
    );
    await expect(client.whoami()).resolves.toEqual({ user_id: '@a:test' });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('reaches the caller unchanged when the token was fine, without a loop', async () => {
    const { client, request, loggedOut } = setup(
      async () => ({ accessToken: 'old' }),
      plain,
    );
    await expect(client.whoami()).rejects.toMatchObject(plain);
    await expect(client.whoami()).rejects.toMatchObject(plain);
    expect(request).toHaveBeenCalledTimes(1);
    expect(loggedOut).not.toHaveBeenCalled();
  });

  it('does not refresh when the homeserver asks for a password', async () => {
    const { client, request } = setup(async () => ({ accessToken: 'new' }), {
      flows: [{ stages: ['m.login.password'] }],
    });
    await expect(client.whoami()).rejects.toMatchObject({ httpStatus: 401 });
    expect(request).not.toHaveBeenCalled();
  });
});

describe('uploadWithMatrixTokenRefresh', () => {
  const rejected = { httpStatus: 401, errcode: 'M_UNKNOWN_TOKEN' };

  it('refreshes through a normal request and repeats the upload once', async () => {
    const { client } = setup(async () => ({ accessToken: 'new' }));
    const upload = vi.fn(async () => {
      if (client.getAccessToken() !== 'new') throw rejected;
      return 'mxc://test/1';
    });
    await expect(uploadWithMatrixTokenRefresh(client, upload)).resolves.toBe(
      'mxc://test/1',
    );
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('gives the upload error back when the refresh fails', async () => {
    const { client } = setup(offline);
    const upload = vi.fn(() => Promise.reject(rejected));
    await expect(uploadWithMatrixTokenRefresh(client, upload)).rejects.toBe(
      rejected,
    );
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('does not repeat an upload aborted while the token was refreshed', async () => {
    const abort = new AbortController();
    const { client } = setup(async () => {
      abort.abort();
      return { accessToken: 'new' };
    });
    const upload = vi.fn(async () => {
      if (client.getAccessToken() !== 'new') throw rejected;
      return 'mxc://test/1';
    });
    await expect(
      uploadWithMatrixTokenRefresh(client, upload, abort.signal),
    ).rejects.toBe(rejected);
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('does not repeat an upload that failed for another reason', async () => {
    const { client, request } = setup(async () => ({ accessToken: 'new' }));
    const tooLarge = { httpStatus: 413 };
    const upload = vi.fn(() => Promise.reject(tooLarge));
    await expect(uploadWithMatrixTokenRefresh(client, upload)).rejects.toBe(
      tooLarge,
    );
    expect(upload).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
  });
});
