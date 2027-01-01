import {
  RECENT_SPACE_ANONYMOUS_OWNER,
  clearRecentSpaceHistory,
  readLastActiveSpaceSlug,
  readRecentSpaceOwner,
  readRecentSpaceSlugs,
  writeRecentSpaceOwner,
} from './recent-space-history';

export const APP_NAV_COUNT_KEY = 'appNavCount';

const LAST_SPACE_SCREEN_KEY = 'hypha.lastSpaceScreen';
const SPACE_OVERLAY_DEPTH_KEY = 'hypha.spaceOverlayDepth';
const COUNTED_SPACE_PATH_KEY = 'hypha.countedSpacePath';

/** These aside routes sit on top of a screen. They are not a screen to return to. */
const SPACE_SETTINGS_OVERLAY_SEGMENTS = new Set([
  'space-configuration',
  'select-settings-action',
  'select-create-action',
  'select-navigation-action',
  'select-activate-action',
]);

function pathWithoutQueryOrHash(pathname: string): string {
  const queryAt = pathname.indexOf('?');
  const hashAt = pathname.indexOf('#');
  let end = pathname.length;
  if (queryAt >= 0) end = queryAt;
  if (hashAt >= 0 && hashAt < end) end = hashAt;
  return pathname.slice(0, end);
}

function pathSegments(pathname: string): string[] {
  return pathWithoutQueryOrHash(pathname)
    .split('/')
    .filter((segment) => segment.length > 0);
}

export function isSpaceSettingsOverlay(pathname: string): boolean {
  return pathSegments(pathname).some((segment) =>
    SPACE_SETTINGS_OVERLAY_SEGMENTS.has(segment),
  );
}

/** URL segment after the space slug. Purpose uses `purpose`. */
export function spaceTabSegment(pathname: string): string {
  const match = pathname.match(/\/[^/]+\/dho\/[^/]+\/([^/]+)/);
  return match?.[1] || 'overview';
}

export function spaceSettingsHref(
  lang: string,
  slug: string,
  pathname: string,
): string {
  return `/${lang}/dho/${slug}/${spaceTabSegment(
    pathname,
  )}/select-settings-action`;
}

export function spaceConfigurationHref(
  lang: string,
  slug: string,
  pathname: string,
): string {
  return `/${lang}/dho/${slug}/${spaceTabSegment(
    pathname,
  )}/space-configuration`;
}

type StoredSpaceScreen = { path: string };

function spaceSlugFromPath(path: string): string | null {
  const match = path.match(/\/dho\/([^/?#]+)/);
  return match?.[1] ?? null;
}

function stripSpaceSettingsOverlay(pathname: string): string {
  const pathOnly = pathWithoutQueryOrHash(pathname);
  const leadingSlash = pathOnly.startsWith('/');
  const stripped = pathOnly
    .split('/')
    .filter(
      (segment) =>
        segment.length > 0 && !SPACE_SETTINGS_OVERLAY_SEGMENTS.has(segment),
    )
    .join('/');
  const withSlash = leadingSlash ? `/${stripped}` : stripped;
  return withSlash.replace(/\/+$/, '') || '/';
}

/** Loaded space row must be the space in the URL before a configuration PATCH. */
export function spaceConfigurationSlugMatches(
  loadedSlug: string,
  urlSlug: string,
): boolean {
  return loadedSlug === urlSlug;
}

/** Overlay stays until the loaded space catches up with the URL. */
export function spaceConfigurationSlugMismatchActive(
  mismatch: boolean,
  loadedSlug: string | undefined,
  urlSlug: string,
): boolean {
  if (!mismatch) return false;
  if (
    loadedSlug != null &&
    spaceConfigurationSlugMatches(loadedSlug, urlSlug)
  ) {
    return false;
  }
  return true;
}

function isDhoSpaceScreenPath(pathname: string): boolean {
  return /\/dho\/[^/]+\//.test(pathname);
}

function readOverlayDepth(): number {
  if (typeof window === 'undefined') return 0;
  const parsed = Number.parseInt(
    window.sessionStorage.getItem(SPACE_OVERLAY_DEPTH_KEY) ?? '0',
    10,
  );
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Remember a real space screen, and how many settings overlays were opened after it.
 * The same pathname is counted once so a repeated effect does not add extra steps.
 */
export function noteSpaceScreenVisit(pathname: string) {
  if (typeof window === 'undefined') return;
  try {
    if (window.sessionStorage.getItem(COUNTED_SPACE_PATH_KEY) === pathname) {
      return;
    }
    window.sessionStorage.setItem(COUNTED_SPACE_PATH_KEY, pathname);
    if (isSpaceSettingsOverlay(pathname)) {
      window.sessionStorage.setItem(
        SPACE_OVERLAY_DEPTH_KEY,
        String(readOverlayDepth() + 1),
      );
      // Settings overlays are not a screen to return to, but they do name the
      // space being edited. Remember that space's underlying tab so a save
      // cannot send the user back to a previously visited space.
      const underlying = stripSpaceSettingsOverlay(pathname);
      if (isDhoSpaceScreenPath(underlying)) {
        const stored: StoredSpaceScreen = { path: underlying };
        window.sessionStorage.setItem(
          LAST_SPACE_SCREEN_KEY,
          JSON.stringify(stored),
        );
      }
      return;
    }
    window.sessionStorage.setItem(SPACE_OVERLAY_DEPTH_KEY, '0');
    if (!isDhoSpaceScreenPath(pathname)) return;
    const stored: StoredSpaceScreen = {
      path: `${pathname}${window.location.search}`,
    };
    window.sessionStorage.setItem(
      LAST_SPACE_SCREEN_KEY,
      JSON.stringify(stored),
    );
  } catch {
    // Private mode can block storage. Navigation still works.
  }
}

function readStoredSpaceScreen(): StoredSpaceScreen | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(LAST_SPACE_SCREEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSpaceScreen;
    if (!parsed || typeof parsed.path !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export type SpaceScreenReturnPlan = { type: 'replace'; path: string };

/**
 * Where a saved configuration should land.
 * Always a concrete path so the overlay can be replaced out of history —
 * stepping back with `history.go` was leaving settings in the stack, so it
 * reopened on the next Back.
 */
export function spaceScreenReturnPlan(input: {
  stored: StoredSpaceScreen | null;
  previousSlug: string;
  nextSlug: string;
  fallbackPath: string;
}): SpaceScreenReturnPlan {
  const storedPath = input.stored?.path;
  const storedSlug = storedPath ? spaceSlugFromPath(storedPath) : null;
  // A tab-global last screen can still be a *different* space (opened
  // settings on B after visiting A). Never follow that after saving B.
  const pathForCurrentSpace =
    storedPath && storedSlug === input.previousSlug
      ? storedPath
      : input.fallbackPath;
  const slugChanged = input.previousSlug !== input.nextSlug;
  const path = slugChanged
    ? pathForCurrentSpace.replace(
        `/dho/${input.previousSlug}/`,
        `/dho/${input.nextSlug}/`,
      )
    : pathForCurrentSpace;
  return {
    type: 'replace',
    path,
  };
}

function clearOverlaySession() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SPACE_OVERLAY_DEPTH_KEY, '0');
    window.sessionStorage.removeItem(COUNTED_SPACE_PATH_KEY);
  } catch {
    // Private mode can block storage. Navigation still works.
  }
}

/**
 * Leave the configuration overlay for the screen that was open before it.
 * Uses replace so settings overlays are not left behind for Back to reopen.
 */
export function navigateToLastSpaceScreen(options: {
  previousSlug: string;
  nextSlug: string;
  fallbackPath: string;
  /** @deprecated Prefer `replace`. Kept so older callers still compile. */
  push?: (href: string) => void;
  replace?: (href: string) => void;
}): SpaceScreenReturnPlan {
  const plan = spaceScreenReturnPlan({
    stored: readStoredSpaceScreen(),
    previousSlug: options.previousSlug,
    nextSlug: options.nextSlug,
    fallbackPath: options.fallbackPath,
  });
  clearOverlaySession();
  const go = options.replace ?? options.push;
  go?.(plan.path);
  return plan;
}

/** Slug from the last real space screen in this tab, if session storage has one. */
export function lastVisitedSpaceSlug(): string | null {
  const stored = readStoredSpaceScreen();
  if (!stored) return null;
  return spaceSlugFromPath(stored.path);
}

/** Same charset as `spaceSlugSchema` — reject path segments like `../network`. */
const SPACE_SLUG = /^[a-z0-9'-]+$/;

function spaceHref(lang: string, slug: string): string | null {
  if (!SPACE_SLUG.test(slug)) return null;
  return `/${lang}/dho/${slug}`;
}

function spaceSlugCandidates(currentSlug?: string | null): string[] {
  return [
    currentSlug,
    readLastActiveSpaceSlug(),
    lastVisitedSpaceSlug(),
    ...readRecentSpaceSlugs(),
  ].filter(
    (slug): slug is string => typeof slug === 'string' && SPACE_SLUG.test(slug),
  );
}

/**
 * The space to reopen: the one on screen, then the one last opened
 * (kept after leaving it), then this tab's last screen, then the visit history.
 * The history still has the real space when an older visit cleared the
 * last-opened mark on the way out.
 */
export function preferredSpaceSlug(currentSlug?: string | null): string | null {
  return spaceSlugCandidates(currentSlug)[0] ?? null;
}

/**
 * Drop stored last-space marks (local + this tab). Signed-out entry already
 * ignores visit history; prefer that over clearing so a later sign-in can
 * still reopen the last space.
 */
export function clearLastVisitedSpaceState(): void {
  clearRecentSpaceHistory();
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(LAST_SPACE_SCREEN_KEY);
  } catch {
    // Ignore storage failures.
  }
}

/**
 * Keeps the spaces a member visited (the shortcuts in the left menu, the last
 * space to reopen) to that member. Call with who is signed in now, or null
 * when nobody is, once that is known.
 *
 * The history is in this browser's storage and outlives a session, so it is
 * stored with its owner. When the owner changes it is dropped: a member signs
 * out, or another member signs in. A member who signs in keeps what the
 * signed-out visitor of this browser opened before. Returns true when the
 * history was dropped.
 */
export function reconcileRecentSpaceOwner(memberId: string | null): boolean {
  const owner = readRecentSpaceOwner();
  const next = memberId?.trim() || RECENT_SPACE_ANONYMOUS_OWNER;
  if (owner === next) return false;
  const ofAnotherMember =
    owner !== null && owner !== RECENT_SPACE_ANONYMOUS_OWNER;
  // Signed out now: whatever is stored may be a member's, so it goes. A
  // history without an owner was stored before owners were recorded.
  const drop = next === RECENT_SPACE_ANONYMOUS_OWNER || ofAnotherMember;
  if (drop) clearLastVisitedSpaceState();
  writeRecentSpaceOwner(next);
  return drop;
}

/**
 * Where `app.hypha.earth` and `/{lang}` land: last space opened (signed-in
 * only), else the first membership, else Network. Other addresses are not
 * rewritten.
 */
export function rootEntryPath(
  lang: string,
  options?: {
    membershipSlugs?: readonly string[];
    /** When false, skip visit history (signed-out entry). Default true. */
    includeVisitHistory?: boolean;
  },
): string {
  if (options?.includeVisitHistory !== false) {
    const visited = preferredSpaceSlug();
    const visitedHref = visited ? spaceHref(lang, visited) : null;
    if (visitedHref) return `${visitedHref}/overview`;
  }

  const firstMembership = (options?.membershipSlugs ?? []).find((slug) =>
    SPACE_SLUG.test(slug),
  );
  if (firstMembership) {
    return `/${lang}/dho/${firstMembership}/overview`;
  }

  return `/${lang}/network`;
}

/**
 * Last real screen for this slug in the current tab, rewritten to `lang`.
 * Settings overlays are skipped so Spaces does not reopen configuration.
 */
function lastSpaceScreenHref(lang: string, slug: string): string | null {
  const stored = readStoredSpaceScreen();
  if (!stored?.path) return null;
  // `noUncheckedIndexedAccess` types `split(...)[0]` as `string | undefined`.
  const pathOnly = stored.path.split('?')[0] ?? '';
  if (!pathOnly || isSpaceSettingsOverlay(pathOnly)) return null;
  const match = pathOnly.match(/^\/([^/]+)\/dho\/([^/]+)(?:\/|$)/);
  if (!match || match[2] !== slug) return null;
  if (match[1] === lang) return pathOnly;
  return pathOnly.replace(`/${match[1]}/`, `/${lang}/`);
}

/**
 * Spaces tab target: the last real screen for the space on screen or last
 * opened (when still a membership); else that space's overview; else the
 * create/join list.
 *
 * Prefer a concrete tab over bare `/dho/{slug}` so Focus → Complete does not
 * prefetch the overview→energy redirect chain that was crashing the client
 * (React #318) when the Spaces tab remounted.
 */
export function spacesTabHref(input: {
  lang: string;
  membershipSlugs: readonly string[];
  /** Space open now, so the tab does not lag one visit behind storage. */
  currentSlug?: string | null;
}): string {
  const { lang, membershipSlugs, currentSlug } = input;
  if (membershipSlugs.length === 0) return `/${lang}/my-spaces`;
  for (const slug of spaceSlugCandidates(currentSlug)) {
    if (!membershipSlugs.includes(slug)) continue;
    const screen = lastSpaceScreenHref(lang, slug);
    if (screen) return screen;
    const href = spaceHref(lang, slug);
    if (href) return `${href}/overview`;
  }
  return `/${lang}/dho/${membershipSlugs[0]}/overview`;
}
