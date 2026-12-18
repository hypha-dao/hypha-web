/** After a failed refresh, how long a rejected token waits before we ask for a new one again. */
export const MATRIX_TOKEN_REFRESH_COOLDOWN_MS = 15_000;

export type MatrixTokenRefresher<T extends { accessToken: string }> = {
  /** The token a new client starts with. */
  setCurrent: (token: T) => void;
  /** Get a token now, also during the cooldown (timer or user action). Rejects when it fails. */
  refresh: () => Promise<T | null>;
  /**
   * Get a token to use instead of one the homeserver rejected. Resolves to null without a session;
   * rejects when the refresh fails, brings the same token back, or failed less than 15 s ago.
   */
  replace: (rejectedToken: string) => Promise<T | null>;
};

/**
 * One per provider, not per client: a client created during recovery must share the request in
 * flight and the cooldown, or a failing refresh repeats with every new client.
 */
export function createMatrixTokenRefresher<T extends { accessToken: string }>(
  requestToken: () => Promise<T | null | undefined>,
): MatrixTokenRefresher<T> {
  let inFlight: Promise<T | null> | null = null;
  let current: T | null = null;
  let retryAt = 0;

  const startCooldown = () => {
    retryAt = Date.now() + MATRIX_TOKEN_REFRESH_COOLDOWN_MS;
  };

  const refresh = () => {
    inFlight ??= (async () => {
      try {
        const token = await requestToken();
        if (!token?.accessToken.trim()) {
          startCooldown();
          return null;
        }
        current = token;
        retryAt = 0;
        return token;
      } catch (error) {
        startCooldown();
        throw error;
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  };

  return {
    setCurrent: (token) => {
      current = token;
    },
    refresh,
    replace: async (rejectedToken) => {
      // Another request may have refreshed while the rejected one was on its way.
      if (current && current.accessToken !== rejectedToken) return current;
      if (!inFlight && Date.now() < retryAt) {
        throw new Error('Matrix token refresh failed recently');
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
    // User-interactive auth also answers 401: it asks for a password, not for a token.
    if (body?.flows) return response;

    let token: string | null | undefined;
    try {
      token = await replaceToken(sent);
    } catch (error) {
      // Without M_UNKNOWN_TOKEN the 401 may not be about the token: the caller gets it as it is.
      if (body?.errcode !== 'M_UNKNOWN_TOKEN') return response;
      throw new Error('Matrix token refresh failed', { cause: error });
    }
    if (!token) return response;
    onNewToken(token);
    headers.set('Authorization', `Bearer ${token}`);
    return fetchImpl(input, { ...init, headers });
  };
}

/** Run an upload, which skips `fetchFn`, and repeat it once if the token was rejected. */
export async function uploadWithMatrixTokenRefresh<R>(
  client: { whoami: () => Promise<unknown> },
  upload: () => Promise<R>,
  /** The upload's own abort signal: once it fires, the upload is not repeated. */
  signal?: AbortSignal,
): Promise<R> {
  try {
    return await upload();
  } catch (error) {
    if ((error as { httpStatus?: number } | null)?.httpStatus !== 401) {
      throw error;
    }
    // A cheap request through `fetchFn` leaves the client with a working token.
    try {
      await client.whoami();
    } catch {
      throw error;
    }
    if (signal?.aborted) throw error;
    return upload();
  }
}
