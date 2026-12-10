/**
 * next-themes storage key used by every Hypha ThemeProvider.
 * Keep in sync with `storageKey="theme"` on ThemeProvider call sites.
 */
export const THEME_STORAGE_KEY = 'theme';

export function themeBootstrapScript({
  storageKey = THEME_STORAGE_KEY,
  defaultTheme,
}: {
  storageKey?: string;
  defaultTheme?: 'light' | 'dark';
} = {}): string {
  const key = storageKey.replace(/'/g, '');
  if (defaultTheme === 'dark') {
    return `(function(){try{var t=localStorage.getItem('${key}');if(t==='light')document.documentElement.classList.remove('dark');else document.documentElement.classList.add('dark');}catch(e){document.documentElement.classList.add('dark');}})();`;
  }
  return `(function(){try{var t=localStorage.getItem('${key}');if(t==='dark')document.documentElement.classList.add('dark');}catch(e){}})();`;
}

/**
 * Blocking head script: paint `.dark` from localStorage before the body
 * (and the opening splash) so the first frame is not stuck in light.
 */
export const THEME_BOOTSTRAP_SCRIPT = themeBootstrapScript();
