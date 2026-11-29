import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseMemberFeedLayout,
  readStoredMemberFeedLayout,
  writeStoredMemberFeedLayout,
} from '../member-feed-layout';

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

describe('member feed layout', () => {
  it('accepts only list and cards', () => {
    expect(parseMemberFeedLayout('list')).toBe('list');
    expect(parseMemberFeedLayout('cards')).toBe('cards');
    expect(parseMemberFeedLayout('board')).toBeNull();
    expect(parseMemberFeedLayout(null)).toBeNull();
  });

  it('remembers the latest selection and opens as cards', () => {
    expect(readStoredMemberFeedLayout()).toBe('cards');
    writeStoredMemberFeedLayout('list');
    expect(readStoredMemberFeedLayout()).toBe('list');
    writeStoredMemberFeedLayout('cards');
    expect(readStoredMemberFeedLayout()).toBe('cards');
  });
});
