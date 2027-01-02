/** After a failed refresh, how long a rejected token waits before we ask for a new one again. */
export const MATRIX_TOKEN_REFRESH_COOLDOWN_MS = 15_000;

/**
 * How many refreshes rejected tokens can cause within the cooldown. The second one covers a new
 * token that was already replaced on the server. More would loop if every new token is rejected.
 */
const MAX_REPLACEMENTS_PER_COOLDOWN = 2;

/** What `fetchFn` throws when the homeserver rejected the token and no new one could be had. */
export const MATRIX_TOKEN_REFRESH_FAILED_MESSAGE =
  'Matrix token refresh failed';

type MatrixToken = { accessToken: string; userId?: string };

export type MatrixTokenRefresher<T extends MatrixToken> = {
  /** The token a new client starts with. Another account drops what is left of the previous one. */
  setCurrent: (token: T) => void;
  /** Get a token now, also during the cooldown (timer or user action). Rejects when it fails. */
  refresh: () => Promise<T | null>;
  /**
   * Get a token to use instead of one the homeserver rejected. Resolves to null without a session;
   * rejects when the refresh fails, brings the same token back, failed less than 15 s ago, or was
   * already repeated in the last 15 s.
   */
  replace: (rejectedToken: string) => Promise<T | null>;
};

/**
 * One per provider, not per client: a client created during recovery must share the request in
 * flight and the cooldown, or a failing refresh repeats with every new client.
 */
export function createMatrixTokenRefresher<T extends MatrixToken>(
  requestToken: () => Promise<T | null | undefined>,
): MatrixTokenRefresher<T> {
  let inFlight: Promise<T | null> | null = null;
  let current: T | null = null;
  let retryAt = 0;
  let windowStart = 0;
  let replacements = 0;
  /** Changes with the account, so a late answer for the previous one is dropped. */
  let session = {};

  const startCooldown = () => {
    retryAt = Date.now() + MATRIX_TOKEN_REFRESH_COOLDOWN_MS;
  };

  const refresh = () => {
    if (inFlight) return inFlight;
    const startedIn = session;
    const assertSameAccount = () => {
      if (session !== startedIn) {
        throw new Error('Matrix token refresh belongs to another account');
      }
    };
    const request = (async () => {
      try {
        const token = await requestToken();
        assertSameAccount();
        if (!token?.accessToken.trim()) {
          startCooldown();
          return null;
        }
        current = token;
        retryAt = 0;
        return token;
      } catch (error) {
        if (session === startedIn) startCooldown();
        throw error;
      }
    })();
    inFlight = request;
    const done = () => {
      if (inFlight === request) inFlight = null;
    };
    request.then(done, done);
    return request;
  };

  return {
    setCurrent: (token) => {
      if (current?.userId !== token.userId) {
        session = {};
        inFlight = null;
        retryAt = 0;
        replacements = 0;
      }
      current = token;
    },
    refresh,
    replace: async (rejectedToken) => {
      // Another request may have refreshed while the rejected one was on its way.
      if (current && current.accessToken !== rejectedToken) return current;
      if (!inFlight) {
        const now = Date.now();
        if (now < retryAt) {
          throw new Error('Matrix token refresh failed recently');
        }
        if (now - windowStart >= MATRIX_TOKEN_REFRESH_COOLDOWN_MS) {
          windowStart = now;
          replacements = 0;
        }
        if (replacements >= MAX_REPLACEMENTS_PER_COOLDOWN) {
          throw new Error('Matrix homeserver keeps rejecting new tokens');
        }
        replacements += 1;
      }
      const token = await refresh();
      if (token?.accessToken === rejectedToken) {
        startCooldown();
        throw new Error('Matrix token refresh returned the rejected token');
      }
      return token;
    },
  };
}

/**
 * Hypha issues Matrix tokens itself, and matrix-js-sdk 43 only refreshes tokens over OAuth2. This
 * `fetchFn` keeps our refresh: when the homeserver rejects the token, get a new one and retry once.
 *
 * - A 401 without M_UNKNOWN_TOKEN (a refusal), or with `flows` (a request for a password): left as
 *   it is.
 * - No session to refresh: the 401 goes to the SDK, which stops syncing and reports the logout.
 * - The refresh failed: throw, so the SDK sees a lost connection and `/sync` keeps retrying. With
 *   the 401 it would stop for good, and a call in progress could not recover.
 *
 * Browser uploads do not come through here: the SDK sends them with XMLHttpRequest.
 */
export function createMatrixTokenRefreshFetch({
  replaceToken,
  onNewToken,
  fetchImpl = (input, init) => globalThis.fetch(input, init),
}: {
  replaceToken: (rejectedToken: string) => Promise<string | null | undefined>;
  onNewToken: (accessToken: string) => void;
  fetchImpl?: typeof globalThis.fetch;
}): typeof globalThis.fetch {
  return async (input, init) => {
    const response = await fetchImpl(input, init);
    if (response.status !== 401) return response;
    const headers = new Headers(init?.headers);
    const sent = headers.get('Authorization')?.replace(/^Bearer /, '');
    if (!sent) return response;
    const body = (await response
      .clone()
      .json()
      .catch(() => null)) as { errcode?: string; flows?: unknown } | null;
    if (body?.errcode !== 'M_UNKNOWN_TOKEN' || body.flows) return response;

    let token: string | null | undefined;
    try {
      token = await replaceToken(sent);
    } catch (error) {
      throw new Error(MATRIX_TOKEN_REFRESH_FAILED_MESSAGE, { cause: error });
    }
    if (!token) return response;
    onNewToken(token);
    headers.set('Authorization', `Bearer ${token}`);
    return fetchImpl(input, { ...init, headers });
  };
}

/** Run an upload, which skips `fetchFn`, and repeat it once if the token was rejected. */
export async function uploadWithMatrixTokenRefresh<R>(
  client: { whoami: () => Promise<unknown>; clientRunning: boolean },
  upload: () => Promise<R>,
  /** The upload's own abort signal: once it fires, stop waiting and do not repeat the upload. */
  signal?: AbortSignal,
): Promise<R> {
  try {
    return await upload();
  } catch (error) {
    if ((error as { errcode?: string } | null)?.errcode !== 'M_UNKNOWN_TOKEN') {
      throw error;
    }
    // A cheap request through `fetchFn` leaves the client with a working token.
    // The refresh itself goes on after an abort: other requests share it.
    await new Promise<void>((resolve, reject) => {
      const giveUp = () => reject(error);
      if (signal?.aborted) return giveUp();
      signal?.addEventListener('abort', giveUp, { once: true });
      client.whoami().then(() => resolve(), giveUp);
    });
    // A stopped client was replaced, perhaps by another account's: do not upload as the old one.
    if (signal?.aborted || !client.clientRunning) throw error;
    return upload();
  }
}

/**
 * True when a request failed because the homeserver rejected the token: the 401 itself
 * (M_UNKNOWN_TOKEN), or the failed refresh `fetchFn` reports in its place, which the SDK wraps
 * as a lost connection.
 */
export function isMatrixTokenRejection(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const { errcode, data, message, cause } = current as {
      errcode?: unknown;
      data?: { errcode?: unknown } | null;
      message?: unknown;
      cause?: unknown;
    };
    if (errcode === 'M_UNKNOWN_TOKEN' || data?.errcode === 'M_UNKNOWN_TOKEN') {
      return true;
    }
    if (
      typeof message === 'string' &&
      message.includes(MATRIX_TOKEN_REFRESH_FAILED_MESSAGE)
    ) {
      return true;
    }
    current = cause;
  }
  return false;
}

/**
 * Send, and when the homeserver rejected the token, send once more with a token asked for now.
 *
 * `fetchFn` already replaces a rejected token, but it spares the server: a refresh that failed
 * is not repeated for 15 s, and only two replacements are made in that time. A person pressing
 * Send is not background work, so their send gets one refresh of its own. Any other failure,
 * a refresh that fails or gives no token, and a second rejection are thrown as the first was.
 *
 * Only for a request that left nothing behind when it was rejected (an event send).
 */
export async function sendWithMatrixTokenRefresh<R>(
  send: () => Promise<R>,
  /** Gives the client a new token. False when there is none for its account. */
  renewToken: () => Promise<boolean>,
): Promise<R> {
  try {
    return await send();
  } catch (error) {
    if (!isMatrixTokenRejection(error)) throw error;
    let renewed = false;
    try {
      renewed = await renewToken();
    } catch {
      // The send failed for its token; that is the error to report.
    }
    if (!renewed) throw error;
    return send();
  }
}
