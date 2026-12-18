export const APP_LAYOUT_MODES = ['focus', 'expanded', 'complete'] as const;

export type AppLayoutMode = (typeof APP_LAYOUT_MODES)[number];

export const APP_LAYOUT_MODE_KEY = 'hypha-app-layout-mode';
export const APP_LAYOUT_MODE_EVENT = 'hypha:app-layout-mode';
/** Fired after invite layout, theme, and language have been saved and stripped. */
export const INVITE_QUERY_APPLIED_EVENT = 'hypha:invite-query-applied';
/** URL query used to open a space already in Focus (e.g. member invites). */
export const APP_LAYOUT_QUERY_KEY = 'layout';

export { spaceInviteSearchParams } from '@hypha-platform/core/space/invite-link';

/**
 * Phone root bar in Focus holds this many screen tabs when the menu overflows.
 * Menus with at most one more screen (`FOCUS_MOBILE_ROOT_SLOTS + 1`) stay
 * entirely on the root bar with no secondary row. Larger menus keep these
 * slots, then the space-name tab opens the secondary menu for the rest.
 */
export const FOCUS_MOBILE_ROOT_SLOTS = 4;

/** In-session override when localStorage cannot persist the layout choice. */
let memoryAppLayoutMode: AppLayoutMode | null = null;

export function isAppLayoutMode(value: unknown): value is AppLayoutMode {
  return value === 'focus' || value === 'expanded' || value === 'complete';
}

/**
 * Phones stay in Focus. Expanded and Complete are for iPad width and up.
 * The stored choice is left unchanged, so a wider screen still opens on it.
 */
export function layoutModeForViewport(
  stored: AppLayoutMode,
  isPhone: boolean,
): AppLayoutMode {
  return isPhone ? 'focus' : stored;
}

export function parseAppLayoutQueryParam(
  value: string | null | undefined,
): AppLayoutMode | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return isAppLayoutMode(trimmed) ? trimmed : null;
}

export function readAppLayoutMode(): AppLayoutMode {
  if (typeof window === 'undefined') return 'complete';
  if (memoryAppLayoutMode) return memoryAppLayoutMode;
  try {
    const value = window.localStorage.getItem(APP_LAYOUT_MODE_KEY);
    return isAppLayoutMode(value) ? value : 'complete';
  } catch {
    return 'complete';
  }
}

/** Persist the layout so the next visit opens on the same choice (e.g. Focus). */
export function writeAppLayoutMode(mode: AppLayoutMode) {
  if (typeof window === 'undefined') return;
  if (!isAppLayoutMode(mode)) return;
  try {
    window.localStorage.setItem(APP_LAYOUT_MODE_KEY, mode);
    memoryAppLayoutMode = null;
  } catch {
    // Private browsing can block storage. Keep the choice for this visit.
    memoryAppLayoutMode = mode;
  }
  window.dispatchEvent(new Event(APP_LAYOUT_MODE_EVENT));
}

export function subscribeAppLayoutMode(
  onChange: (mode: AppLayoutMode) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const sync = () => onChange(readAppLayoutMode());
  const onStorage = (event: StorageEvent) => {
    if (event.key && event.key !== APP_LAYOUT_MODE_KEY) return;
    // Another tab wrote storage — prefer that over a failed local write.
    memoryAppLayoutMode = null;
    sync();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(APP_LAYOUT_MODE_EVENT, sync);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(APP_LAYOUT_MODE_EVENT, sync);
  };
}

export type AppMenuKind = 'home' | 'messages' | 'wallet' | 'spaces' | 'network';

/** Home, Messages, Wallet, Spaces, and Network — the app menus, not space screens. */
export function appMenuKind(href?: string): AppMenuKind | null {
  if (!href) return null;
  if (href.includes('/network')) return 'network';
  if (href.includes('/my-wallet')) return 'wallet';
  if (href.includes('/messages') || href.includes('/connections')) {
    return 'messages';
  }
  if (href.includes('/my-spaces') || /\/dho\//.test(href)) return 'spaces';
  if (href.includes('/home') || href.includes('/my-dashboard')) return 'home';
  return null;
}

/**
 * Which app-menu links stay on screen.
 * Complete is today's menu. Expanded is that menu without Network.
 * Focus hides the app menu; the space's own screens take its place on mobile.
 */
export function isAppMenuItemVisible(
  mode: AppLayoutMode,
  href?: string,
): boolean {
  const kind = appMenuKind(href);
  if (!kind) return true;
  if (mode === 'focus') return false;
  if (mode === 'expanded') return kind !== 'network';
  return true;
}

/**
 * Whether the current page belongs in this layout. Focus is space screens
 * only. Expanded drops Network. Complete keeps every page. When the page
 * does not belong, switching layout opens the last visited space (Spaces).
 */
export function isPathIncludedInAppLayout(
  mode: AppLayoutMode,
  pathname: string,
): boolean {
  if (mode === 'complete') return true;
  if (mode === 'expanded') return appMenuKind(pathname) !== 'network';
  return /\/dho\/[^/]+/.test(pathname);
}

/**
 * Focus mobile menus. `items` must already be the space's activated screens,
 * in the space's saved order. Five or fewer stay entirely on the root bar.
 * Larger menus keep `FOCUS_MOBILE_ROOT_SLOTS` on the root bar; the rest open
 * from the space-name tab. Reordering screens moves them between the two.
 */
export function splitFocusMobileSections<T>(items: readonly T[]): {
  root: T[];
  more: T[];
} {
  if (items.length <= FOCUS_MOBILE_ROOT_SLOTS + 1) {
    return { root: [...items], more: [] };
  }
  return {
    root: items.slice(0, FOCUS_MOBILE_ROOT_SLOTS),
    more: items.slice(FOCUS_MOBILE_ROOT_SLOTS),
  };
}

/**
 * Secondary row in Focus.
 * An open overflow screen keeps the rest of the space menu on that row.
 * A space screen already on the root bar has no secondary row. Space Messages
 * must not pick up Messages / Suggestions / Archived — that strip is the
 * member inbox, and its URL is not a space route.
 * Off a space, the member strip (inbox, wallet, home) stays.
 */
export function focusMobileSecondaryItems<TOverflow, TMember>(options: {
  overflowActive: boolean;
  overflow: readonly TOverflow[];
  onSpaceRoute: boolean;
  memberStrip: readonly TMember[];
}): Array<TOverflow | TMember> {
  if (options.overflowActive) return [...options.overflow];
  if (options.onSpaceRoute) return [];
  return [...options.memberStrip];
}

/** Label for the Focus tab that opens the secondary menu. */
export function focusNounTabLabel(
  kind: string,
  customWord: string,
  labels: {
    space: string;
    community: string;
    organisation: string;
    ecosystem: string;
    other: string;
  },
): string {
  switch (kind) {
    case 'community':
      return labels.community;
    case 'organisation':
      return labels.organisation;
    case 'ecosystem':
      return labels.ecosystem;
    case 'other': {
      const word = customWord.trim();
      return word.length > 0 ? word : labels.other;
    }
    default:
      return labels.space;
  }
}
