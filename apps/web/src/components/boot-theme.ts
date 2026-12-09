/** Same key as ThemeProvider `storageKey="theme"`. */
export const BOOT_THEME_STORAGE_KEY = 'theme';

/** Whether the saved theme preference is dark. */
export function isStoredThemeDark(
  storage: Pick<Storage, 'getItem'> | null | undefined = typeof window ===
  'undefined'
    ? null
    : window.localStorage,
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(BOOT_THEME_STORAGE_KEY) === 'dark';
  } catch {
    return false;
  }
}
