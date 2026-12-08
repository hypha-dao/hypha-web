import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearStoredSignalFeedFilters,
  readStoredSignalFeedFilters,
  SIGNAL_FEED_FILTERS_STORAGE_KEY,
  writeStoredSignalFeedFilters,
} from '../signal-feed-filters-storage';

function installMemoryStorage() {
  const memory = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  };
  vi.stubGlobal('window', { localStorage });
}

beforeEach(() => {
  installMemoryStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('signal feed filters storage', () => {
  it('round-trips filters for a space and clears them', () => {
    writeStoredSignalFeedFilters('flywheel', {
      personIds: [7, 7, 3],
      types: ['Need', 'bogus' as 'Need', 'Insight'],
      domains: ['general', '', 'builders'],
    });

    expect(readStoredSignalFeedFilters('flywheel')).toEqual({
      personIds: [7, 3],
      types: ['Need', 'Insight'],
      domains: ['general', 'builders'],
    });
    expect(
      window.localStorage.getItem(
        `${SIGNAL_FEED_FILTERS_STORAGE_KEY}:flywheel`,
      ),
    ).toBeTruthy();

    clearStoredSignalFeedFilters('flywheel');
    expect(readStoredSignalFeedFilters('flywheel')).toEqual({
      personIds: [],
      types: [],
      domains: [],
    });
    expect(
      window.localStorage.getItem(
        `${SIGNAL_FEED_FILTERS_STORAGE_KEY}:flywheel`,
      ),
    ).toBeNull();
  });

  it('keeps spaces independent', () => {
    writeStoredSignalFeedFilters('a', {
      personIds: [1],
      types: ['Need'],
      domains: ['general'],
    });
    expect(readStoredSignalFeedFilters('b')).toEqual({
      personIds: [],
      types: [],
      domains: [],
    });
  });
});
