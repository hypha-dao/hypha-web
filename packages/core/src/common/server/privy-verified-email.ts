import 'server-only';

import { PrivyClient } from '@privy-io/node';

/** The part of the Privy user lookup this module reads. */
export type PrivyEmailLookup = (
  userId: string,
  signal: AbortSignal,
) => Promise<{
  linked_accounts?: Array<{
    type: string;
    address?: unknown;
    email?: unknown;
  }>;
}>;

export type PrivyVerifiedEmailResult =
  | { ok: true; email: string | null }
  | { ok: false; reason: string };

/** For the whole lookup: the SDK's own timeout ends when the response headers arrive. */
const LOOKUP_DEADLINE_MS = 10_000;

function defaultLookup(): PrivyEmailLookup | null {
  const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID;
  const appSecret = process.env.PRIVY_APP_SECRET;
  if (!appId || !appSecret) return null;
  // A person waits on this call: fail fast instead of the SDK's 60 s default.
  const privy = new PrivyClient({
    appId,
    appSecret,
    timeout: 5_000,
    maxRetries: 1,
  });
  // `users().get()` reads an identity token; the lookup by user id is `_get`.
  return (userId, signal) => privy.users()._get(userId, { signal });
}

/** Rejects at the deadline even when the lookup ignores the signal. */
async function withDeadline<T>(
  run: (signal: AbortSignal) => Promise<T>,
  ms: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`no answer after ${ms} ms`));
      controller.abort();
    }, ms);
  });
  try {
    return await Promise.race([run(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The email this account proved it owns, in lower case: the one it signs in with, else the
 * Google or Apple one (the same order as `useAuthentication`). Other linked accounts do not
 * count. `email: null` means it has none. The user id must come from a verified token.
 */
export async function findPrivyVerifiedEmail(
  userId: string,
  lookup: PrivyEmailLookup | null = defaultLookup(),
  deadlineMs = LOOKUP_DEADLINE_MS,
): Promise<PrivyVerifiedEmailResult> {
  if (!lookup) {
    return {
      ok: false,
      reason:
        'Missing required environment variables: NEXT_PUBLIC_PRIVY_APP_ID, PRIVY_APP_SECRET',
    };
  }
  try {
    const user = await withDeadline(
      (signal) => lookup(userId, signal),
      deadlineMs,
    );
    const accounts = user.linked_accounts ?? [];
    const find = (type: string) =>
      accounts.find((account) => account.type === type);
    const email = [
      find('email')?.address,
      find('google_oauth')?.email,
      find('apple_oauth')?.email,
    ].find(
      (value): value is string =>
        typeof value === 'string' && value.includes('@'),
    );
    return { ok: true, email: email?.trim().toLowerCase() ?? null };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error';
    console.warn('Privy email lookup failed:', reason);
    return { ok: false, reason };
  }
}
