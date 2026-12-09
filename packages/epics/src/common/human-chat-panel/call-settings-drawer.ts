/**
 * The settings drawer of the call (#2597): a vertical glass bar on the right edge with the call's
 * set-up controls (background, recording, settings, layout, receive quality). It starts open in
 * the large views and closed in small windows (dock, PiP, phone); the member's last choice per
 * kind of window is remembered.
 */
export const CALL_SETTINGS_DRAWER_KEY_LARGE = 'hypha.call.settingsDrawer.large';
export const CALL_SETTINGS_DRAWER_KEY_COMPACT =
  'hypha.call.settingsDrawer.compact';

function keyFor(compact: boolean): string {
  return compact
    ? CALL_SETTINGS_DRAWER_KEY_COMPACT
    : CALL_SETTINGS_DRAWER_KEY_LARGE;
}

/** Call it inside a `try`: with site data blocked, reading the property itself throws. */
function browserStorage(): Storage | null {
  return typeof window === 'undefined' ? null : window.localStorage;
}

export function readCallSettingsDrawerOpen(
  compact: boolean,
  storage?: Pick<Storage, 'getItem'> | null,
): boolean {
  try {
    const source = storage === undefined ? browserStorage() : storage;
    const raw = source?.getItem(keyFor(compact));
    if (raw === 'open') return true;
    if (raw === 'closed') return false;
  } catch {
    // Storage blocked: the default below.
  }
  return !compact;
}

export function persistCallSettingsDrawerOpen(
  compact: boolean,
  open: boolean,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const target = storage === undefined ? browserStorage() : storage;
    target?.setItem(keyFor(compact), open ? 'open' : 'closed');
  } catch {
    // Private mode: the choice lasts for this page only.
  }
}
