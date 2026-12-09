// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearPendingLoginEntry,
  markPendingLoginEntry,
  peekPendingLoginEntry,
} from '../pending-login-entry';

describe('pending login entry', () => {
  beforeEach(() => {
    const session = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => session.get(key) ?? null,
      setItem: (key: string, value: string) => {
        session.set(key, value);
      },
      removeItem: (key: string) => {
        session.delete(key);
      },
      clear: () => session.clear(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('marks a pending entry that survives until cleared', () => {
    expect(peekPendingLoginEntry()).toBe(false);
    markPendingLoginEntry();
    expect(peekPendingLoginEntry()).toBe(true);
    clearPendingLoginEntry();
    expect(peekPendingLoginEntry()).toBe(false);
  });
});
