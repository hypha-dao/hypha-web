import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  readStoredSignalFeedSort,
  readStoredSignalFeedTimeFrame,
  writeStoredSignalFeedSort,
  writeStoredSignalFeedTimeFrame,
} from '../signal-feed-sort';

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

describe('signal feed sort', () => {
  it('defaults to top by voting power and ignores unknown values', () => {
    expect(readStoredSignalFeedSort()).toBe('top-power');
    writeStoredSignalFeedSort('top-voters');
    expect(readStoredSignalFeedSort()).toBe('top-voters');
    window.localStorage.setItem('hypha.coherenceFeedSort', 'board');
    expect(readStoredSignalFeedSort()).toBe('top-power');
  });

  it('defaults the time window to this week and maps legacy windows', () => {
    expect(readStoredSignalFeedTimeFrame()).toBe('week');
    writeStoredSignalFeedTimeFrame('month');
    expect(readStoredSignalFeedTimeFrame()).toBe('month');
    window.localStorage.setItem('hypha.coherenceFeedTimeFrame', '7d');
    expect(readStoredSignalFeedTimeFrame()).toBe('week');
    window.localStorage.setItem('hypha.coherenceFeedTimeFrame', 'bogus');
    expect(readStoredSignalFeedTimeFrame()).toBe('week');
  });
});
