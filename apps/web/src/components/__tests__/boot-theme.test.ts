import { describe, expect, it } from 'vitest';

import { BOOT_THEME_STORAGE_KEY, isStoredThemeDark } from '../boot-theme';

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => {
      map.delete(key);
    },
    setItem: (key, value) => {
      map.set(key, String(value));
    },
  };
}

describe('isStoredThemeDark', () => {
  it('is true only when the saved theme value is dark', () => {
    expect(isStoredThemeDark(memoryStorage({ theme: 'dark' }))).toBe(true);
    expect(isStoredThemeDark(memoryStorage({ theme: 'light' }))).toBe(false);
    expect(isStoredThemeDark(memoryStorage({}))).toBe(false);
    expect(isStoredThemeDark(null)).toBe(false);
  });

  it('reads the same storage key ThemeProvider uses', () => {
    expect(BOOT_THEME_STORAGE_KEY).toBe('theme');
    const storage = memoryStorage({ [BOOT_THEME_STORAGE_KEY]: 'dark' });
    expect(isStoredThemeDark(storage)).toBe(true);
  });
});
