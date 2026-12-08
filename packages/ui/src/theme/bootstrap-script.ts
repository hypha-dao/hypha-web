/**
 * next-themes storage key used by every Hypha ThemeProvider.
 * Keep in sync with `storageKey="theme"` on ThemeProvider call sites.
 */
export const THEME_STORAGE_KEY = 'theme';

/**
 * Blocking head script: paint `.dark` from localStorage before the body
 * (and the opening splash) so the first frame is not stuck in light.
 */
export const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');if(t==='dark')document.documentElement.classList.add('dark');}catch(e){}})();`;
