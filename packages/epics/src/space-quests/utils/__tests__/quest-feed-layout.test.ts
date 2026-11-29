import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseQuestFeedLayout,
  readStoredQuestFeedLayout,
  writeStoredQuestFeedLayout,
} from '../quest-feed-layout';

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

describe('quest feed layout', () => {
  it('accepts only list and cards', () => {
    expect(parseQuestFeedLayout('list')).toBe('list');
    expect(parseQuestFeedLayout('cards')).toBe('cards');
    expect(parseQuestFeedLayout('board')).toBeNull();
    expect(parseQuestFeedLayout(null)).toBeNull();
  });

  it('remembers the latest selection and opens as cards', () => {
    expect(readStoredQuestFeedLayout()).toBe('cards');
    writeStoredQuestFeedLayout('list');
    expect(readStoredQuestFeedLayout()).toBe('list');
    writeStoredQuestFeedLayout('cards');
    expect(readStoredQuestFeedLayout()).toBe('cards');
  });
});
