import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseTreasuryFeedLayout,
  readStoredTreasuryFeedLayout,
  writeStoredTreasuryFeedLayout,
} from '../treasury-feed-layout';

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

describe('treasury feed layout', () => {
  it('accepts only list and cards', () => {
    expect(parseTreasuryFeedLayout('list')).toBe('list');
    expect(parseTreasuryFeedLayout('cards')).toBe('cards');
    expect(parseTreasuryFeedLayout('board')).toBeNull();
    expect(parseTreasuryFeedLayout(null)).toBeNull();
  });

  it('remembers the latest selection and opens as cards', () => {
    expect(readStoredTreasuryFeedLayout()).toBe('cards');
    writeStoredTreasuryFeedLayout('list');
    expect(readStoredTreasuryFeedLayout()).toBe('list');
    writeStoredTreasuryFeedLayout('cards');
    expect(readStoredTreasuryFeedLayout()).toBe('cards');
  });
});
