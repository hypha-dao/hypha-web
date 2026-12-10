import { describe, expect, it } from 'vitest';

import {
  THEME_BOOTSTRAP_SCRIPT,
  THEME_STORAGE_KEY,
  themeBootstrapScript,
} from '../bootstrap-script';

describe('THEME_BOOTSTRAP_SCRIPT', () => {
  it('targets the ThemeProvider storage key and adds .dark for dark', () => {
    expect(THEME_STORAGE_KEY).toBe('theme');
    expect(THEME_BOOTSTRAP_SCRIPT).toContain(`localStorage.getItem('theme')`);
    expect(THEME_BOOTSTRAP_SCRIPT).toContain("t==='dark'");
    expect(THEME_BOOTSTRAP_SCRIPT).toContain(
      "document.documentElement.classList.add('dark')",
    );
  });

  it('defaults the investor portal to dark unless light is stored', () => {
    const script = themeBootstrapScript({
      storageKey: 'investor-portal-theme',
      defaultTheme: 'dark',
    });
    expect(script).toContain(`localStorage.getItem('investor-portal-theme')`);
    expect(script).toContain("t==='light'");
    expect(script).toContain("classList.remove('dark')");
    expect(script).toContain("classList.add('dark')");
  });
});
