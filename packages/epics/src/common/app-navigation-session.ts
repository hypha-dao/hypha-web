export const APP_NAV_COUNT_KEY = 'appNavCount';

const LAST_SPACE_SCREEN_KEY = 'hypha.lastSpaceScreen';
const SPACE_OVERLAY_DEPTH_KEY = 'hypha.spaceOverlayDepth';
const COUNTED_SPACE_PATH_KEY = 'hypha.countedSpacePath';

/** These aside routes sit on top of a screen. They are not a screen to return to. */
const SPACE_SETTINGS_OVERLAY =
  /\/(space-configuration|select-settings-action|select-create-action|select-navigation-action|select-activate-action)(\/|$)/;

export function isSpaceSettingsOverlay(pathname: string): boolean {
  return SPACE_SETTINGS_OVERLAY.test(pathname);
}

/** URL segment after the space slug. North Star stays `north-star`. */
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
      return;
    }
    window.sessionStorage.setItem(SPACE_OVERLAY_DEPTH_KEY, '0');
    if (!/\/dho\/[^/]+\//.test(pathname)) return;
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
  const slugChanged = input.previousSlug !== input.nextSlug;
  const rewrite = (path: string) =>
    slugChanged
      ? path.replace(`/dho/${input.previousSlug}/`, `/dho/${input.nextSlug}/`)
      : path;
  return {
    type: 'replace',
    path: rewrite(input.stored?.path ?? input.fallbackPath),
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

/** Slug from the last real space screen, if session storage has one. */
export function lastVisitedSpaceSlug(): string | null {
  const stored = readStoredSpaceScreen();
  if (!stored) return null;
  const match = stored.path.match(/\/dho\/([^/?#]+)/);
  return match?.[1] ?? null;
}

/**
 * Spaces tab target: last visited membership, else first membership,
 * else the create/join list.
 */
export function spacesTabHref(input: {
  lang: string;
  membershipSlugs: readonly string[];
}): string {
  const { lang, membershipSlugs } = input;
  if (membershipSlugs.length === 0) return `/${lang}/my-spaces`;
  const last = lastVisitedSpaceSlug();
  if (last && membershipSlugs.includes(last)) {
    return `/${lang}/dho/${last}`;
  }
  return `/${lang}/dho/${membershipSlugs[0]}`;
}
