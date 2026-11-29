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

export type SpaceScreenReturnPlan =
  | { type: 'history'; delta: number }
  | { type: 'push'; path: string };

/** Where a saved configuration should land, and whether history can reach it. */
export function spaceScreenReturnPlan(input: {
  stored: StoredSpaceScreen | null;
  overlayDepth: number;
  previousSlug: string;
  nextSlug: string;
  fallbackPath: string;
}): SpaceScreenReturnPlan {
  const slugChanged = input.previousSlug !== input.nextSlug;
  const rewrite = (path: string) =>
    slugChanged
      ? path.replace(`/dho/${input.previousSlug}/`, `/dho/${input.nextSlug}/`)
      : path;
  const destination = rewrite(input.stored?.path ?? input.fallbackPath);
  if (!input.stored || slugChanged) {
    return { type: 'push', path: destination };
  }
  if (input.overlayDepth > 0) {
    return { type: 'history', delta: input.overlayDepth };
  }
  return { type: 'push', path: destination };
}

/**
 * Leave the configuration overlay for the screen that was open before it.
 * History back drops the overlay, so it does not reopen on the way to that screen.
 */
export function navigateToLastSpaceScreen(options: {
  previousSlug: string;
  nextSlug: string;
  fallbackPath: string;
  push: (href: string) => void;
}): SpaceScreenReturnPlan {
  const plan = spaceScreenReturnPlan({
    stored: readStoredSpaceScreen(),
    overlayDepth: readOverlayDepth(),
    previousSlug: options.previousSlug,
    nextSlug: options.nextSlug,
    fallbackPath: options.fallbackPath,
  });
  if (plan.type === 'history') {
    window.history.go(-plan.delta);
    return plan;
  }
  options.push(plan.path);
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
