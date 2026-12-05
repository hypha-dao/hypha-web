export const APP_LAYOUT_MODES = ['focus', 'expanded', 'complete'] as const;

export type AppLayoutMode = (typeof APP_LAYOUT_MODES)[number];

export const APP_LAYOUT_MODE_KEY = 'hypha-app-layout-mode';
export const APP_LAYOUT_MODE_EVENT = 'hypha:app-layout-mode';
/** URL query used to open a space already in Focus (e.g. member invites). */
export const APP_LAYOUT_QUERY_KEY = 'layout';

/**
 * Phone root bar in Focus holds this many space screens. The next slot is the
 * space's own name (Space, Community, Organisation, Ecosystem, or a custom
 * word), and only that slot opens the secondary menu. Screens past the root
 * slots live there. Reordering screens moves them between the two.
 */
export const FOCUS_MOBILE_ROOT_SLOTS = 4;

export function isAppLayoutMode(value: unknown): value is AppLayoutMode {
  return value === 'focus' || value === 'expanded' || value === 'complete';
}

export function parseAppLayoutQueryParam(
  value: string | null | undefined,
): AppLayoutMode | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return isAppLayoutMode(trimmed) ? trimmed : null;
}

/** `invite` + Focus so an invite link opens the space in Focus. */
export function spaceInviteSearchParams(token: string): string {
  const params = new URLSearchParams();
  params.set('invite', token);
  params.set(APP_LAYOUT_QUERY_KEY, 'focus');
  return params.toString();
}

export function readAppLayoutMode(): AppLayoutMode {
  if (typeof window === 'undefined') return 'complete';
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
  } catch {
    // Private browsing can block storage. The choice still applies this visit.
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
 * Focus mobile menus. `items` must already be the space's activated screens,
 * in the space's saved order. The first slots are the root bar. The rest are
 * the secondary menu, opened from the space-name tab. Reordering screens
 * moves them between the two.
 */
export function splitFocusMobileSections<T>(items: readonly T[]): {
  root: T[];
  more: T[];
} {
  return {
    root: items.slice(0, FOCUS_MOBILE_ROOT_SLOTS),
    more: items.slice(FOCUS_MOBILE_ROOT_SLOTS),
  };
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
