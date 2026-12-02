import { describe, expect, it } from 'vitest';
import {
  CALL_SETTINGS_DRAWER_KEY_COMPACT,
  CALL_SETTINGS_DRAWER_KEY_LARGE,
  persistCallSettingsDrawerOpen,
  readCallSettingsDrawerOpen,
} from '../call-settings-drawer';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    data,
  };
}

describe('settings drawer storage', () => {
  it('starts open in the large views and closed in small windows', () => {
    expect(readCallSettingsDrawerOpen(false, memoryStorage())).toBe(true);
    expect(readCallSettingsDrawerOpen(true, memoryStorage())).toBe(false);
  });

  it('remembers the choice per kind of window', () => {
    const storage = memoryStorage();
    persistCallSettingsDrawerOpen(false, false, storage);
    persistCallSettingsDrawerOpen(true, true, storage);
    expect(storage.data.get(CALL_SETTINGS_DRAWER_KEY_LARGE)).toBe('closed');
    expect(storage.data.get(CALL_SETTINGS_DRAWER_KEY_COMPACT)).toBe('open');
    expect(readCallSettingsDrawerOpen(false, storage)).toBe(false);
    expect(readCallSettingsDrawerOpen(true, storage)).toBe(true);
  });

  it('ignores junk and survives a storage that throws', () => {
    expect(
      readCallSettingsDrawerOpen(
        true,
        memoryStorage({ [CALL_SETTINGS_DRAWER_KEY_COMPACT]: 'maybe' }),
      ),
    ).toBe(false);
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readCallSettingsDrawerOpen(false, throwing)).toBe(true);
    expect(() =>
      persistCallSettingsDrawerOpen(false, true, throwing),
    ).not.toThrow();
  });
});
