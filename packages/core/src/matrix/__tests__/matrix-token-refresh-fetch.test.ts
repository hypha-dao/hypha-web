import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient, type MatrixClient } from 'matrix-js-sdk';
import {
  createMatrixTokenRefresher,
  createMatrixTokenRefreshFetch,
  isMatrixTokenRejection,
  MATRIX_TOKEN_REFRESH_COOLDOWN_MS,
  sendWithMatrixTokenRefresh,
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
    if (path.includes('/send/')) return json(200, { event_id: '$sent' });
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

  it('can be asked again when the request throws at once', async () => {
    const request = vi
      .fn<[], Promise<Token>>()
      .mockImplementationOnce(() => {
        throw new Error('not ready');
      })
      .mockResolvedValue({ accessToken: 'new' });
    const refresher = createMatrixTokenRefresher(request);
    await expect(refresher.refresh()).rejects.toThrow('not ready');
    await expect(refresher.refresh()).resolves.toEqual({ accessToken: 'new' });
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

describe('a 401 that is a refusal or a password prompt', () => {
  it.each([
    ['a refusal', { errcode: 'M_UNAUTHORIZED', error: 'No' }],
    ['a password prompt', { flows: [{ stages: ['m.login.password'] }] }],
  ])('reaches the caller as it is: %s', async (_name, rejection) => {
    const { client, sent, request, loggedOut } = setup(
      async () => ({ accessToken: 'new' }),
      rejection,
    );
    await expect(client.whoami()).rejects.toMatchObject({ httpStatus: 401 });
    expect(sent).toHaveLength(1);
    expect(request).not.toHaveBeenCalled();
    expect(loggedOut).not.toHaveBeenCalled();
  });

  it('is not repeated for a password prompt with M_UNKNOWN_TOKEN', async () => {
    const { client, sent, request, loggedOut } = setup(
      async () => ({ accessToken: 'new' }),
      { ...UNKNOWN_TOKEN, flows: [{ stages: ['m.login.password'] }] },
    );
    await expect(client.whoami()).rejects.toMatchObject(UNKNOWN_TOKEN);
    expect(sent).toHaveLength(1);
    expect(request).not.toHaveBeenCalled();
    // The SDK reports this code as a logout, and the provider then recovers the session.
    expect(loggedOut).toHaveBeenCalledTimes(1);
  });
});

describe('a homeserver that rejects every new token', () => {
  it('gets two refreshes per 15 s, not a loop', async () => {
    let issued = 0;
    const { client, request, loggedOut } = setup(async () => ({
      accessToken: `bad-${++issued}`,
    }));
    await expect(client.whoami()).rejects.toThrow('token refresh failed');
    await expect(client.whoami()).rejects.toThrow('token refresh failed');
    expect(request).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(MATRIX_TOKEN_REFRESH_COOLDOWN_MS);
    request.mockResolvedValue({ accessToken: 'new' });
    await expect(client.whoami()).resolves.toEqual({ user_id: '@a:test' });
    expect(request).toHaveBeenCalledTimes(3);
    expect(loggedOut).not.toHaveBeenCalled();
  });
});

describe('an account switch while a refresh is running', () => {
  const tokenA = { accessToken: 'a1', userId: '@a:test' };
  const tokenB = { accessToken: 'b1', userId: '@b:test' };

  it('drops the late answer and refreshes for the new account', async () => {
    let answerA!: (token: typeof tokenA) => void;
    const request = vi
      .fn<[], Promise<typeof tokenA>>()
      .mockImplementationOnce(() => new Promise((r) => (answerA = r)))
      .mockResolvedValue({ ...tokenB, accessToken: 'b2' });
    const refresher = createMatrixTokenRefresher(request);
    refresher.setCurrent(tokenA);
    const late = refresher.replace('a1');
    refresher.setCurrent(tokenB);
    answerA({ ...tokenA, accessToken: 'a2' });
    await expect(late).rejects.toThrow('another account');

    await expect(refresher.replace('b1')).resolves.toMatchObject({
      accessToken: 'b2',
      userId: '@b:test',
    });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('does not hold the new account back when the old refresh fails', async () => {
    let failA!: (error: Error) => void;
    const request = vi
      .fn<[], Promise<typeof tokenA>>()
      .mockImplementationOnce(() => new Promise((_, r) => (failA = r)))
      .mockResolvedValue({ ...tokenB, accessToken: 'b2' });
    const refresher = createMatrixTokenRefresher(request);
    refresher.setCurrent(tokenA);
    const late = refresher.replace('a1');
    refresher.setCurrent(tokenB);
    failA(new Error('offline'));
    await expect(late).rejects.toThrow('offline');
    await expect(refresher.replace('b1')).resolves.toMatchObject({
      accessToken: 'b2',
    });
  });
});

describe('uploadWithMatrixTokenRefresh', () => {
  const rejected = { httpStatus: 401, errcode: 'M_UNKNOWN_TOKEN' };

  /** `setup`, with the client marked as started. */
  function setupRunning(...args: Parameters<typeof setup>) {
    const result = setup(...args);
    result.client.clientRunning = true;
    return result;
  }

  it('refreshes through a normal request and repeats the upload once', async () => {
    const { client } = setupRunning(async () => ({ accessToken: 'new' }));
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
    const { client } = setupRunning(offline);
    const upload = vi.fn(() => Promise.reject(rejected));
    await expect(uploadWithMatrixTokenRefresh(client, upload)).rejects.toBe(
      rejected,
    );
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('does not repeat an upload aborted while the token was refreshed', async () => {
    const abort = new AbortController();
    const { client } = setupRunning(async () => {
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

  it('stops waiting for a slow refresh as soon as the upload is aborted', async () => {
    const abort = new AbortController();
    const { client, request } = setupRunning(
      () => new Promise(() => undefined),
    );
    const upload = vi.fn(() => Promise.reject(rejected));
    const result = uploadWithMatrixTokenRefresh(client, upload, abort.signal);
    const settled = expect(result).rejects.toBe(rejected);
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    abort.abort();
    await settled;
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('does not repeat an upload on a client stopped in the meantime', async () => {
    const { client } = setupRunning(async () => {
      client.stopClient();
      return { accessToken: 'new' };
    });
    const upload = vi.fn(async () => {
      if (client.getAccessToken() !== 'new') throw rejected;
      return 'mxc://test/1';
    });
    await expect(uploadWithMatrixTokenRefresh(client, upload)).rejects.toBe(
      rejected,
    );
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['is too large', { httpStatus: 413, errcode: 'M_TOO_LARGE' }],
    ['is refused', { httpStatus: 401, errcode: 'M_UNAUTHORIZED' }],
  ])('does not repeat an upload that %s', async (_name, failure) => {
    const { client, sent, request } = setupRunning(async () => ({
      accessToken: 'new',
    }));
    const upload = vi.fn(() => Promise.reject(failure));
    await expect(uploadWithMatrixTokenRefresh(client, upload)).rejects.toBe(
      failure,
    );
    expect(upload).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(0);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('sendWithMatrixTokenRefresh', () => {
  const message = { msgtype: 'm.text', body: 'hello' } as never;
  const sendTo = (client: MatrixClient) => () =>
    client.sendEvent('!room:test', 'm.room.message' as never, message);
  /** What the provider does for a send: a token asked for now, given to the client. */
  const renewWith =
    (
      client: MatrixClient,
      refresher: { refresh: () => Promise<Token | null> },
    ) =>
    async () => {
      const token = await refresher.refresh();
      if (!token) return false;
      client.setAccessToken(token.accessToken);
      return true;
    };
  const sendsOf = (sent: { path: string; token: string }[]) =>
    sent.filter((s) => s.path.includes('/send/')).map((s) => s.token);

  it('a plain send fails during the cooldown of a refresh that failed a moment ago', async () => {
    const requestToken = vi
      .fn<[], Promise<Token>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ accessToken: 'new' });
    const { client, sent, request, refresher } = setup(requestToken);
    // A background request met the rejected token first; its refresh failed.
    await expect(client.whoami()).rejects.toThrow('token refresh failed');
    expect(request).toHaveBeenCalledTimes(1);

    // Without a refresh of its own the send fails on the rejected token, and
    // no new token is asked for until the cooldown ends.
    sent.length = 0;
    const outcome = sendTo(client)().then(
      () => 'sent',
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(MATRIX_TOKEN_REFRESH_COOLDOWN_MS - 1);
    expect(isMatrixTokenRejection(await outcome)).toBe(true);
    expect(new Set(sendsOf(sent))).toEqual(new Set(['Bearer old']));
    expect(request).toHaveBeenCalledTimes(1);
    expect(refresher).toBeDefined();
  });

  it('gives a send one refresh of its own and repeats it once', async () => {
    const requestToken = vi
      .fn<[], Promise<Token>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ accessToken: 'new' });
    const { client, sent, request, refresher } = setup(requestToken);
    await expect(client.whoami()).rejects.toThrow('token refresh failed');
    sent.length = 0;

    const answer = await sendWithMatrixTokenRefresh(
      sendTo(client),
      renewWith(client, refresher),
    );

    expect(answer.event_id).toBe('$sent');
    expect(request).toHaveBeenCalledTimes(2);
    expect(sendsOf(sent)).toEqual(['Bearer old', 'Bearer new']);
    expect(client.getAccessToken()).toBe('new');
  });

  it('gets a refresh after the homeserver rejected two new tokens in 15 s', async () => {
    const requestToken = vi
      .fn<[], Promise<Token>>()
      .mockResolvedValueOnce({ accessToken: 'stale-1' })
      .mockResolvedValueOnce({ accessToken: 'stale-2' })
      .mockResolvedValue({ accessToken: 'new' });
    const { client, request, refresher } = setup(requestToken);
    // Two replacements were rejected in turn (another session of the same
    // account replaced them): `fetchFn` asks for no third one for 15 s.
    await expect(client.whoami()).rejects.toBeDefined();
    await expect(client.whoami()).rejects.toThrow('token refresh failed');
    expect(request).toHaveBeenCalledTimes(2);

    const answer = await sendWithMatrixTokenRefresh(
      sendTo(client),
      renewWith(client, refresher),
    );
    expect(answer.event_id).toBe('$sent');
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('does not repeat a send that failed for another reason', async () => {
    const failure = Object.assign(new Error('Too large'), {
      errcode: 'M_TOO_LARGE',
    });
    const send = vi.fn(async () => {
      throw failure;
    });
    const renew = vi.fn(async () => true);
    await expect(sendWithMatrixTokenRefresh(send, renew)).rejects.toBe(failure);
    expect(send).toHaveBeenCalledTimes(1);
    expect(renew).not.toHaveBeenCalled();
  });

  it.each([
    ['gives no token', async () => false],
    [
      'fails',
      async () => {
        throw new Error('offline');
      },
    ],
  ])(
    'reports the rejected send when the refresh %s',
    async (_name, renewToken) => {
      const rejection = Object.assign(new Error('Unknown token'), {
        errcode: 'M_UNKNOWN_TOKEN',
      });
      const send = vi.fn(async () => {
        throw rejection;
      });
      await expect(sendWithMatrixTokenRefresh(send, renewToken)).rejects.toBe(
        rejection,
      );
      expect(send).toHaveBeenCalledTimes(1);
    },
  );

  it('repeats the send once only', async () => {
    const rejection = { errcode: 'M_UNKNOWN_TOKEN' };
    const send = vi.fn(async () => {
      throw rejection;
    });
    const renew = vi.fn(async () => true);
    await expect(sendWithMatrixTokenRefresh(send, renew)).rejects.toBe(
      rejection,
    );
    expect(send).toHaveBeenCalledTimes(2);
    expect(renew).toHaveBeenCalledTimes(1);
  });
});

describe('isMatrixTokenRejection', () => {
  it.each([
    [{ errcode: 'M_UNKNOWN_TOKEN' }, true],
    [{ data: { errcode: 'M_UNKNOWN_TOKEN' } }, true],
    [
      new Error('fetch failed', {
        cause: new Error('Matrix token refresh failed'),
      }),
      true,
    ],
    [{ errcode: 'M_FORBIDDEN' }, false],
    [new Error('fetch failed', { cause: new Error('offline') }), false],
    [null, false],
    ['Unknown token', false],
  ])('%o -> %s', (error, expected) => {
    expect(isMatrixTokenRejection(error)).toBe(expected);
  });
});
