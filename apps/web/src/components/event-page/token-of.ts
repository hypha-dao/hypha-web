/**
 * The token when it belongs to `accountId`, else null. Privy gives the token of whoever is signed in
 * at that moment, which can be someone else by the time a request leaves. Only for that: the server
 * is what verifies a token.
 */
export function tokenOf(
  accountId: string | null,
  token: string | null,
): string | null {
  if (!accountId || !token) return null;
  try {
    const payload = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)).sub === accountId ? token : null;
  } catch {
    return null;
  }
}
