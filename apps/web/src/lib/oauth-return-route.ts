/**
 * The lightweight page a sign-in coming back from a provider (Google, ...)
 * lands on, and the rules both sides of it share: the middleware that sends
 * the return there, and the page that completes it.
 *
 * Privy sends the provider's answer to the address the sign-in started from
 * (`redirect_to: window.location.href`; its SDK has no setting for another
 * one), so the return used to boot the whole app before Privy could exchange
 * the code. The middleware now forwards that one request to this page, which
 * mounts Privy and nothing else, and the page goes back to the address the
 * sign-in started from once the person is signed in. The app's own post-login
 * redirect then runs there, on the same address and with the same stored
 * state as before: where the person ends up is decided by the same code.
 *
 * Nothing changes at Privy: the address it redirects to is still the page the
 * sign-in started from, so no allowed-redirect setting is involved.
 *
 * No imports: this file runs in the middleware (edge) and in the browser.
 */

export const OAUTH_RETURN_PATH = '/auth/oauth-return';

/** Where to go once signed in: the address the sign-in started from. */
export const OAUTH_RETURN_TO_PARAM = 'to';

/** What Privy adds to the address of a returning sign-in. */
export const PRIVY_OAUTH_PARAMS = [
  'privy_oauth_code',
  'privy_oauth_state',
  'privy_oauth_provider',
] as const;

/**
 * Set by the page when it could not start Privy and hands the return back to
 * the app, which then completes it as it always did. Short-lived.
 */
export const OAUTH_RETURN_SKIP_COOKIE = 'hypha-oauth-return-skip';
export const OAUTH_RETURN_SKIP_MAX_AGE_S = 60;

/** `HYPHA_OAUTH_RETURN_ROUTE=off` turns the forwarding off: the app completes every return itself. */
export function isOAuthReturnRouteEnabled(
  value: string | undefined = process.env.HYPHA_OAUTH_RETURN_ROUTE,
): boolean {
  const flag = value?.trim().toLowerCase();
  return !(flag === 'off' || flag === 'false' || flag === '0');
}

export function hasPrivyOAuthParams(search: URLSearchParams): boolean {
  return PRIVY_OAUTH_PARAMS.every((name) => Boolean(search.get(name)));
}

/**
 * A path on this site, or `/`. Never another origin (`//host`, `/\host`, a
 * scheme), and never this page itself.
 */
export function safeReturnPath(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '/';
  const value = raw.trim();
  if (!value.startsWith('/') || value.startsWith('//')) return '/';
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return '/';
  let url: URL;
  try {
    url = new URL(value, 'http://oauth-return.invalid');
  } catch {
    return '/';
  }
  if (url.origin !== 'http://oauth-return.invalid') return '/';
  if (
    url.pathname === OAUTH_RETURN_PATH ||
    url.pathname.startsWith(`${OAUTH_RETURN_PATH}/`)
  ) {
    return '/';
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export type OAuthReturnRequest = {
  method: string;
  pathname: string;
  /** The query string, with or without the leading `?`. */
  search: string;
  cookieNames: readonly string[];
  enabled?: boolean;
};

/**
 * Where the middleware sends a returning sign-in, as `path?query`, or `null`
 * to let the app answer as before.
 *
 * Only a page request that carries all three of Privy's parameters, from a
 * browser with no Privy session: a signed-in person coming back from a
 * provider is linking an account, which the app completes itself.
 */
export function oauthReturnForwardTarget({
  method,
  pathname,
  search,
  cookieNames,
  enabled = isOAuthReturnRouteEnabled(),
}: OAuthReturnRequest): string | null {
  if (!enabled) return null;
  if (method !== 'GET') return null;
  if (
    pathname === OAUTH_RETURN_PATH ||
    pathname.startsWith(`${OAUTH_RETURN_PATH}/`)
  ) {
    return null;
  }
  const params = new URLSearchParams(search);
  if (!hasPrivyOAuthParams(params)) return null;
  const names = cookieNames.map((name) => name.toLowerCase());
  if (names.includes(OAUTH_RETURN_SKIP_COOKIE)) return null;
  if (names.some((name) => name.startsWith('privy-'))) return null;

  const forwarded = new URLSearchParams();
  for (const name of PRIVY_OAUTH_PARAMS) {
    forwarded.set(name, params.get(name) as string);
    params.delete(name);
  }
  // A `to` of the page's own is not the app's: it is rebuilt here.
  const rest = params.toString();
  const origin = safeReturnPath(`${pathname}${rest ? `?${rest}` : ''}`);
  forwarded.set(OAUTH_RETURN_TO_PARAM, origin);
  return `${OAUTH_RETURN_PATH}?${forwarded.toString()}`;
}

/**
 * The address the sign-in started from with Privy's parameters put back: the
 * app completes the return itself, as it did before this page existed.
 */
export function handBackPath(search: string): string {
  const params = new URLSearchParams(search);
  const url = new URL(
    safeReturnPath(params.get(OAUTH_RETURN_TO_PARAM)),
    'http://oauth-return.invalid',
  );
  for (const name of PRIVY_OAUTH_PARAMS) {
    const value = params.get(name);
    if (value) url.searchParams.set(name, value);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Privy did not start within this: the app completes the return itself. */
export const OAUTH_RETURN_NOT_READY_MAX_MS = 10_000;
/** A return that neither signed in nor failed within this goes back as it is. */
export const OAUTH_RETURN_MAX_MS = 20_000;
/**
 * A return that ended signed out is only believed after this long: Privy
 * clears the address a moment before it reports the person as signed in.
 */
export const OAUTH_RETURN_SIGNED_OUT_GRACE_MS = 1_500;

export type OAuthReturnStep =
  /** Nothing to do yet. */
  | 'wait'
  /** Go to the address the sign-in started from. */
  | 'continue'
  /** Go there with Privy's parameters: the app completes the return. */
  | 'hand-back';

export type OAuthReturnSnapshot = {
  /** Privy has loaded and knows whether there is a session. */
  ready: boolean;
  authenticated: boolean;
  /** Privy's own window (progress, success, an error, a first wallet) is open. */
  isModalOpen: boolean;
  /** The address still carries Privy's parameters. */
  oauthInProgress: boolean;
  /** Opened by Privy as a popup: it reports to its opener and closes itself. */
  isPopup: boolean;
  /** Since the page loaded. */
  elapsedMs: number;
  /** Since the address stopped carrying Privy's parameters; `null` while it does. */
  sinceOAuthEndedMs: number | null;
};

export function resolveOAuthReturnStep(
  now: OAuthReturnSnapshot,
): OAuthReturnStep {
  if (now.isPopup) return 'wait';
  if (!now.ready) {
    if (now.elapsedMs < OAUTH_RETURN_NOT_READY_MAX_MS) return 'wait';
    return now.oauthInProgress ? 'hand-back' : 'continue';
  }
  // Privy's window closes by itself after a sign-in, and stays open for what
  // the person still has to do in it (terms, a first wallet, an error).
  if (now.isModalOpen) return 'wait';
  if (now.authenticated) return 'continue';
  if (now.oauthInProgress) {
    return now.elapsedMs < OAUTH_RETURN_MAX_MS ? 'wait' : 'continue';
  }
  return (now.sinceOAuthEndedMs ?? 0) >= OAUTH_RETURN_SIGNED_OUT_GRACE_MS
    ? 'continue'
    : 'wait';
}
