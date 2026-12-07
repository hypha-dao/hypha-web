import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MOBILE_MESSAGES_SCOPE_EVENT,
  MOBILE_MESSAGES_SCOPE_KEY,
  messagesListSpaceSlug,
  readMobileMessagesScope,
  subscribeMobileMessagesScope,
  writeMobileMessagesScope,
} from '../mobile-messages-scope';

describe('messagesListSpaceSlug', () => {
  it('keeps a space list on a wide layout', () => {
    expect(
      messagesListSpaceSlug({
        spaceSlug: 'hypha-platform',
        scope: 'all',
        choiceApplies: false,
      }),
    ).toBe('hypha-platform');
  });

  it('keeps a space list when the narrow choice is space', () => {
    expect(
      messagesListSpaceSlug({
        spaceSlug: ' hypha-platform ',
        scope: 'space',
        choiceApplies: true,
      }),
    ).toBe('hypha-platform');
  });

  it('drops the space so both lists show every message', () => {
    expect(
      messagesListSpaceSlug({
        spaceSlug: 'hypha-platform',
        scope: 'all',
        choiceApplies: true,
      }),
    ).toBeUndefined();
  });

  it('has no space to apply when the page is not a space', () => {
    expect(
      messagesListSpaceSlug({
        spaceSlug: '  ',
        scope: 'space',
        choiceApplies: true,
      }),
    ).toBeUndefined();
  });
});

describe('readMobileMessagesScope / writeMobileMessagesScope', () => {
  afterEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });
    vi.stubGlobal('window', {
      localStorage: globalThis.localStorage,
      dispatchEvent: () => true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });
    writeMobileMessagesScope('space');
    vi.unstubAllGlobals();
  });

  it('stores a plain all or space value for the next visit', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });
    vi.stubGlobal('window', {
      localStorage: globalThis.localStorage,
      dispatchEvent: () => true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });

    expect(readMobileMessagesScope()).toBe('space');
    writeMobileMessagesScope('all');
    expect(store.get(MOBILE_MESSAGES_SCOPE_KEY)).toBe('all');
    expect(readMobileMessagesScope()).toBe('all');
  });

  it('ignores a stored value that is not all or space', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => '{"scope":"all"}',
      setItem: () => undefined,
      removeItem: () => undefined,
    });
    vi.stubGlobal('window', {
      localStorage: globalThis.localStorage,
      dispatchEvent: () => true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });

    expect(readMobileMessagesScope()).toBe('space');
  });

  it('keeps the choice for this visit when storage writes fail', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => undefined,
    });
    vi.stubGlobal('window', {
      localStorage: globalThis.localStorage,
      dispatchEvent: () => true,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });

    writeMobileMessagesScope('all');
    expect(readMobileMessagesScope()).toBe('all');
  });

  it('updates every open list when the choice changes', () => {
    const store = new Map<string, string>();
    const listeners = new Set<(event: Event) => void>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });
    vi.stubGlobal('window', {
      localStorage: globalThis.localStorage,
      dispatchEvent: (event: Event) => {
        listeners.forEach((listener) => listener(event));
        return true;
      },
      addEventListener: (type: string, listener: (event: Event) => void) => {
        if (type === MOBILE_MESSAGES_SCOPE_EVENT) listeners.add(listener);
      },
      removeEventListener: (type: string, listener: (event: Event) => void) => {
        if (type === MOBILE_MESSAGES_SCOPE_EVENT) listeners.delete(listener);
      },
    });

    const seen: string[] = [];
    const stop = subscribeMobileMessagesScope((scope) => {
      seen.push(scope);
    });
    writeMobileMessagesScope('all');
    writeMobileMessagesScope('space');
    stop();
    writeMobileMessagesScope('all');
    expect(seen).toEqual(['all', 'space']);
  });
});
