import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  readStoredSignalFeedSort,
  writeStoredSignalFeedSort,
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
  it('remembers the latest selection and ignores unknown values', () => {
    expect(readStoredSignalFeedSort()).toBe('new');
    writeStoredSignalFeedSort('top-voters');
    expect(readStoredSignalFeedSort()).toBe('top-voters');
    window.localStorage.setItem('hypha.coherenceFeedSort', 'board');
    expect(readStoredSignalFeedSort()).toBe('new');
  });
});
