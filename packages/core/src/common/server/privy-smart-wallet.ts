import 'server-only';

import { PrivyClient } from '@privy-io/node';

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/** The part of the Privy user lookup this module reads. */
export type PrivyUserLookup = (userId: string) => Promise<{
  linked_accounts?: Array<{ type: string; address?: unknown }>;
}>;

export type PrivySmartWalletResult =
  | { ok: true; address: `0x${string}` | null }
  | { ok: false; reason: string };

function defaultLookup(): PrivyUserLookup | null {
  const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID;
  const appSecret = process.env.PRIVY_APP_SECRET;
  if (!appId || !appSecret) return null;
  // Sign-up waits on this call: fail fast instead of the SDK's 60 s default.
  const privy = new PrivyClient({
    appId,
    appSecret,
    timeout: 5_000,
    maxRetries: 1,
  });
  // `users().get()` reads an identity token; the lookup by user id is `_get`.
  return (userId) => privy.users()._get(userId);
}

/**
 * The smart wallet Privy has linked to this account: the address the app
 * uses for on-chain actions (joining spaces, voting). `address: null` means
 * the account has none yet. The user id must come from a verified token.
 */
export async function findPrivySmartWalletAddress(
  userId: string,
  lookup: PrivyUserLookup | null = defaultLookup(),
): Promise<PrivySmartWalletResult> {
  if (!lookup) {
    return {
      ok: false,
      reason:
        'Missing required environment variables: NEXT_PUBLIC_PRIVY_APP_ID, PRIVY_APP_SECRET',
    };
  }
  try {
    const user = await lookup(userId);
    const wallet = (user.linked_accounts ?? []).find(
      (account) =>
        account.type === 'smart_wallet' &&
        typeof account.address === 'string' &&
        ADDRESS_RE.test(account.address),
    );
    return {
      ok: true,
      address: (wallet?.address as `0x${string}` | undefined) ?? null,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error';
    console.warn('Privy wallet lookup failed:', reason);
    return { ok: false, reason };
  }
}
