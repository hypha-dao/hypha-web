import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseDocumentFeedLayout,
  readStoredDocumentFeedLayout,
  writeStoredDocumentFeedLayout,
} from '../document-feed-layout';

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

describe('document feed layout', () => {
  it('accepts only list and cards', () => {
    expect(parseDocumentFeedLayout('list')).toBe('list');
    expect(parseDocumentFeedLayout('cards')).toBe('cards');
    expect(parseDocumentFeedLayout('board')).toBeNull();
    expect(parseDocumentFeedLayout(null)).toBeNull();
  });

  it('remembers the latest selection and opens as cards', () => {
    expect(readStoredDocumentFeedLayout()).toBe('cards');
    writeStoredDocumentFeedLayout('list');
    expect(readStoredDocumentFeedLayout()).toBe('list');
    writeStoredDocumentFeedLayout('cards');
    expect(readStoredDocumentFeedLayout()).toBe('cards');
  });
});
