'use client';

import {
  clearAuthReturnPath,
  consumeAuthReturnPath,
  pathnameFromAuthReturnValue,
  localeFromAuthReturnSearch,
  peekAuthReturnPath,
  pickAuthReturnSearch,
  searchFromAuthReturnValue,
} from './auth-return-path';

const VALID_DHO_TABS = new Set([
  'overview',
  'ecosystem-navigation',
  'coherence',
  'agreements',
  'members',
  'treasury',
  'banking',
  'rewards',
  'memory',
  'context',
  'compass',
  'purpose',
  'north-star',
  'quests',
  'energy',
  'pipeline',
  'calendar',
  'wallet',
  'messages',
]);

const DHO_SPACE_SLUG_FROM_PATH = /^\/[^/]+\/dho\/([^/]+)/;

function getDhoSpaceSlugFromPathname(pathname: string): string | undefined {
  return pathname.match(DHO_SPACE_SLUG_FROM_PATH)?.[1];
}

function getDhoSpaceContextPath({
  pathname,
  lang,
  spaceSlug,
}: {
  pathname: string;
  lang: string;
  spaceSlug: string;
}): string {
  const match = pathname.match(/^\/[^/]+\/dho\/[^/]+(?:\/([^/]+))?/);
  if (!match) {
    return pathname;
  }

  const nextSegment = match[1];
  const activeTab =
    nextSegment && VALID_DHO_TABS.has(nextSegment) ? nextSegment : 'overview';

  return `/${lang}/dho/${spaceSlug}/${activeTab}`;
}

type ResolvePostAuthRedirectPathParams = {
  pathname: string;
  lang?: string;
  baseRedirectPath: string;
  consume?: boolean;
};

export function resolvePostAuthRedirectPath({
  pathname,
  lang,
  baseRedirectPath,
  consume = true,
}: ResolvePostAuthRedirectPathParams): string | null {
  const storedPath = consume ? consumeAuthReturnPath() : peekAuthReturnPath();
  if (!storedPath) {
    return null;
  }

  const pathOnly = pathnameFromAuthReturnValue(storedPath);
  const preservedSearch = pickAuthReturnSearch(
    searchFromAuthReturnValue(storedPath),
  );

  const spaceSlug = getDhoSpaceSlugFromPathname(pathOnly);
  const destinationLang = localeFromAuthReturnSearch(preservedSearch) ?? lang;
  if (spaceSlug && destinationLang) {
    return (
      getDhoSpaceContextPath({
        pathname: pathOnly,
        lang: destinationLang,
        spaceSlug,
      }) + preservedSearch
    );
  }

  if (consume) {
    clearAuthReturnPath();
  }

  return `${pathOnly}${preservedSearch}`;
}

export function resolvePostAuthRedirectPathOrDefault(
  params: ResolvePostAuthRedirectPathParams,
): string {
  const resolved = resolvePostAuthRedirectPath(params);
  if (resolved) {
    return resolved;
  }

  if (params.pathname.includes('/dho/')) {
    return params.pathname;
  }

  return params.baseRedirectPath;
}

function pathHasInvite(path: string): boolean {
  const queryIndex = path.indexOf('?');
  if (queryIndex === -1 || !path.includes('/dho/')) return false;
  return new URLSearchParams(path.slice(queryIndex + 1)).has('invite');
}

/**
 * Finished signup destination (phone Focus included):
 * 1. Stored space/invite return path — always followed (`saveAuthReturnPath`
 *    only stores `/dho/...`, so invites and plain space links both win).
 * 2. Otherwise bare `/{lang}` (last space → membership → Network), not Home.
 */
export function resolveSignupDestination({
  lang,
  homePath: _homePath,
}: {
  lang?: string;
  /** Kept for callers; unused. Entry path replaced Home. */
  homePath?: string;
}): string {
  const entryPath = accountLoginEntryPath(lang);
  const returnPath = resolvePostAuthRedirectPath({
    pathname: '',
    lang,
    baseRedirectPath: entryPath,
  });
  // Only DHO paths are ever stored; follow every one (invite or space link).
  if (returnPath) return returnPath;
  return entryPath;
}

/**
 * A later replace that only has the path must not drop `invite` from the
 * space the person is already on.
 */
export function keepSpaceInviteSearch(path: string, search: string): string {
  if (!path || path.includes('?') || !path.includes('/dho/')) return path;
  const preserved = pickAuthReturnSearch(search);
  const raw = preserved.startsWith('?') ? preserved.slice(1) : preserved;
  if (!raw || !new URLSearchParams(raw).has('invite')) return path;
  return `${path}${preserved}`;
}

/**
 * Authenticated entry. A Privy session with no `people` row opens the welcome
 * flow. A session that already has a profile opens Home (explicit home links).
 * Returning sign-in and finished signup (when no space/invite return) use
 * {@link accountLoginEntryPath} — last space → membership → Network.
 * Never `/interactive-create` (space AI) and never `/my-spaces`.
 */
export function resolveAccountEntryPath({
  lang,
  hasProfile,
}: {
  lang?: string;
  hasProfile: boolean;
}): string {
  return hasProfile ? accountHomePath(lang) : accountSignupPath(lang);
}

/**
 * Where a returning sign-in lands when there is no space/invite return path.
 * Bare `/{lang}` runs the app-root entry (last space → membership → Network).
 * Space links and invites still win via the auth return path.
 */
export function accountLoginEntryPath(lang?: string): string {
  return lang ? `/${lang}` : '/';
}

function accountHomePath(lang?: string): string {
  return lang ? `/${lang}/home` : '/home';
}

function accountSignupPath(lang?: string): string {
  return lang ? `/${lang}/profile/signup` : '/profile/signup';
}
