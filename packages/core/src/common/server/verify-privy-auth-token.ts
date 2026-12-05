import 'server-only';

/**
 * Privy access-token verification for server routes that need `user_id`.
 * Uses `@privy-io/node` (same as `apps/web` matrix/token route), not chat-server's
 * jose/JWKS helper — that path validates only and does not expose the subject.
 */
import { PrivyClient } from '@privy-io/node';
export type VerifyPrivyAuthTokenResult =
  | { ok: true; userId: string }
  | { ok: false; reason: string };

/**
 * One client per app credentials, kept for the life of the server instance. The client holds
 * the cache of Privy's public signing keys, so reusing it avoids fetching the keys on every
 * verification. Created on first use, and only when the credentials are present.
 */
let cachedClient:
  | { appId: string; appSecret: string; client: PrivyClient }
  | undefined;

function privyClientFor(appId: string, appSecret: string): PrivyClient {
  if (cachedClient?.appId !== appId || cachedClient.appSecret !== appSecret) {
    cachedClient = {
      appId,
      appSecret,
      client: new PrivyClient({ appId, appSecret }),
    };
  }
  return cachedClient.client;
}

export async function verifyPrivyAuthToken(
  token: string,
): Promise<VerifyPrivyAuthTokenResult> {
  const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID;
  const appSecret = process.env.PRIVY_APP_SECRET;

  if (!appId || !appSecret) {
    return {
      ok: false,
      reason:
        'Missing required environment variables: NEXT_PUBLIC_PRIVY_APP_ID, PRIVY_APP_SECRET',
    };
  }

  try {
    const { user_id: userId } = await privyClientFor(appId, appSecret)
      .utils()
      .auth()
      .verifyAuthToken(token);
    return { ok: true, userId };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown auth error';
    console.warn('Privy auth verification failed:', message);
    return { ok: false, reason: message };
  }
}
