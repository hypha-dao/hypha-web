'use client';

/**
 * A sign-in coming back from a provider (Google, ...): the address carries
 * Privy's `privy_oauth_code`, and Privy completes the sign-in once its own
 * scripts have run. Until it has, background work the page would otherwise
 * start (the chat engine, loading other screens ahead) only competes with it
 * for the phone's processor and connection.
 *
 * Privy removes the code from the address when it is done, so the address is
 * read once, when the document is new.
 */

/** A sign-in that has not completed by then is not held for any longer. */
export const OAUTH_RETURN_HOLD_MS = 20_000;

export function isOAuthReturnSearch(search: string): boolean {
  return /[?&]privy_oauth_code=/.test(search);
}

let oauthReturn: { since: number } | false | null = null;

/**
 * How much longer background work should stay out of the way of a returning
 * sign-in, in ms. 0 when this document is not one, or has waited long enough.
 * The caller stops holding as soon as the person is signed in. Never call it
 * while rendering: the server cannot answer it.
 */
export function oauthReturnHoldMs(now: number = Date.now()): number {
  if (oauthReturn === null) {
    try {
      oauthReturn = isOAuthReturnSearch(window.location.search)
        ? { since: now }
        : false;
    } catch {
      oauthReturn = false;
    }
  }
  if (!oauthReturn) return 0;
  return Math.max(0, oauthReturn.since + OAUTH_RETURN_HOLD_MS - now);
}

export function resetOAuthReturnForTests() {
  oauthReturn = null;
}
