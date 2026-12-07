import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APP_LAYOUT_MODE_KEY,
  FOCUS_MOBILE_ROOT_SLOTS,
  focusNounTabLabel,
  isAppMenuItemVisible,
  isPathIncludedInAppLayout,
  layoutModeForViewport,
  parseAppLayoutQueryParam,
  readAppLayoutMode,
  spaceInviteSearchParams,
  focusMobileSecondaryItems,
  splitFocusMobileSections,
  writeAppLayoutMode,
} from '../app-layout-mode';

describe('readAppLayoutMode / writeAppLayoutMode', () => {
  afterEach(() => {
    // Clear any in-memory override left by a failed write in a prior test.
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
    writeAppLayoutMode('complete');
    vi.unstubAllGlobals();
  });

  it('keeps Focus for the next visit', () => {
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

    expect(readAppLayoutMode()).toBe('complete');
    writeAppLayoutMode('focus');
    expect(store.get(APP_LAYOUT_MODE_KEY)).toBe('focus');
    expect(readAppLayoutMode()).toBe('focus');
  });

  it('keeps the selected mode when storage writes fail', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => 'complete',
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

    writeAppLayoutMode('focus');
    expect(readAppLayoutMode()).toBe('focus');
  });
});

describe('parseAppLayoutQueryParam', () => {
  it('accepts focus, expanded, and complete only', () => {
    expect(parseAppLayoutQueryParam('focus')).toBe('focus');
    expect(parseAppLayoutQueryParam('expanded')).toBe('expanded');
    expect(parseAppLayoutQueryParam('complete')).toBe('complete');
    expect(parseAppLayoutQueryParam(' Focus ')).toBe(null);
    expect(parseAppLayoutQueryParam('network')).toBe(null);
    expect(parseAppLayoutQueryParam(null)).toBe(null);
  });
});

describe('spaceInviteSearchParams', () => {
  it('puts invite and Focus on the same query', () => {
    expect(spaceInviteSearchParams('invite-token-sentinel')).toBe(
      'invite=invite-token-sentinel&layout=focus',
    );
  });
});

describe('layoutModeForViewport', () => {
  it('keeps a phone in Focus without changing the stored choice', () => {
    expect(layoutModeForViewport('complete', true)).toBe('focus');
    expect(layoutModeForViewport('expanded', true)).toBe('focus');
    expect(layoutModeForViewport('focus', true)).toBe('focus');
  });

  it('keeps the stored choice from iPad width up', () => {
    expect(layoutModeForViewport('complete', false)).toBe('complete');
    expect(layoutModeForViewport('expanded', false)).toBe('expanded');
    expect(layoutModeForViewport('focus', false)).toBe('focus');
  });
});

describe('isPathIncludedInAppLayout', () => {
  it('keeps every page in complete', () => {
    expect(isPathIncludedInAppLayout('complete', '/en/home')).toBe(true);
    expect(isPathIncludedInAppLayout('complete', '/en/network')).toBe(true);
  });

  it('keeps non-Network pages in expanded and drops Network', () => {
    expect(isPathIncludedInAppLayout('expanded', '/en/home')).toBe(true);
    expect(isPathIncludedInAppLayout('expanded', '/en/messages')).toBe(true);
    expect(
      isPathIncludedInAppLayout('expanded', '/en/dho/hypha/overview'),
    ).toBe(true);
    expect(isPathIncludedInAppLayout('expanded', '/en/network')).toBe(false);
    expect(isPathIncludedInAppLayout('expanded', '/en/network/exchange')).toBe(
      false,
    );
  });

  it('keeps only space screens in focus', () => {
    expect(isPathIncludedInAppLayout('focus', '/en/dho/hypha/overview')).toBe(
      true,
    );
    expect(isPathIncludedInAppLayout('focus', '/en/dho/hypha')).toBe(true);
    expect(isPathIncludedInAppLayout('focus', '/en/home')).toBe(false);
    expect(isPathIncludedInAppLayout('focus', '/en/messages')).toBe(false);
    expect(isPathIncludedInAppLayout('focus', '/en/my-wallet')).toBe(false);
    expect(isPathIncludedInAppLayout('focus', '/en/my-spaces')).toBe(false);
    expect(isPathIncludedInAppLayout('focus', '/en/network')).toBe(false);
  });
});

describe('isAppMenuItemVisible', () => {
  it('keeps every app menu in complete', () => {
    expect(isAppMenuItemVisible('complete', '/en/home')).toBe(true);
    expect(isAppMenuItemVisible('complete', '/en/messages')).toBe(true);
    expect(isAppMenuItemVisible('complete', '/en/my-wallet')).toBe(true);
    expect(isAppMenuItemVisible('complete', '/en/my-spaces')).toBe(true);
    expect(isAppMenuItemVisible('complete', '/en/network')).toBe(true);
  });

  it('drops only network in expanded', () => {
    expect(isAppMenuItemVisible('expanded', '/en/home')).toBe(true);
    expect(isAppMenuItemVisible('expanded', '/en/messages')).toBe(true);
    expect(isAppMenuItemVisible('expanded', '/en/my-wallet')).toBe(true);
    expect(isAppMenuItemVisible('expanded', '/en/my-spaces')).toBe(true);
    expect(isAppMenuItemVisible('expanded', '/en/network')).toBe(false);
    expect(isAppMenuItemVisible('expanded', '/en/network/exchange')).toBe(
      false,
    );
  });

  it('hides the app menu in focus and leaves other links alone', () => {
    expect(isAppMenuItemVisible('focus', '/en/home')).toBe(false);
    expect(isAppMenuItemVisible('focus', '/en/messages')).toBe(false);
    expect(isAppMenuItemVisible('focus', '/en/my-wallet')).toBe(false);
    expect(isAppMenuItemVisible('focus', '/en/my-spaces')).toBe(false);
    expect(isAppMenuItemVisible('focus', '/en/network')).toBe(false);
    expect(isAppMenuItemVisible('focus', '/en/profile/member-sentinel')).toBe(
      true,
    );
  });
});

describe('splitFocusMobileSections', () => {
  it('puts the first screens on the root bar and the rest in the secondary menu', () => {
    const items = [
      'overview',
      'energy',
      'wallet',
      'messages',
      'coherence',
      'agreements',
      'treasury',
      'members',
    ].map((key) => ({ key }));

    const { root, more } = splitFocusMobileSections(items);

    expect(root.map((item) => item.key)).toEqual([
      'overview',
      'energy',
      'wallet',
      'messages',
    ]);
    expect(more.map((item) => item.key)).toEqual([
      'coherence',
      'agreements',
      'treasury',
      'members',
    ]);
    expect(root).toHaveLength(FOCUS_MOBILE_ROOT_SLOTS);
  });

  it('follows a different screen order into the root bar', () => {
    const items = [
      'treasury',
      'members',
      'agreements',
      'overview',
      'coherence',
      'quests',
    ].map((key) => ({ key }));

    const { root, more } = splitFocusMobileSections(items);

    expect(root.map((item) => item.key)).toEqual([
      'treasury',
      'members',
      'agreements',
      'overview',
    ]);
    expect(more.map((item) => item.key)).toEqual(['coherence', 'quests']);
  });

  it('keeps a short menu entirely on the root bar', () => {
    const items = [{ key: 'overview' }, { key: 'members' }];
    expect(splitFocusMobileSections(items)).toEqual({
      root: items,
      more: [],
    });
  });

  it('keeps five screens on the root bar with no secondary row', () => {
    const items = ['overview', 'energy', 'wallet', 'messages', 'coherence'].map(
      (key) => ({ key }),
    );

    expect(splitFocusMobileSections(items)).toEqual({
      root: items,
      more: [],
    });
  });
});

const nounLabels = {
  space: 'Space',
  community: 'Community',
  organisation: 'Organisation',
  ecosystem: 'Ecosystem',
  other: 'Other',
};

describe('focusMobileSecondaryItems', () => {
  const overflow = [{ key: 'agreements' }, { key: 'members' }];
  const memberStrip = [
    { key: 'messages' },
    { key: 'suggestions' },
    { key: 'archived' },
  ];

  it('keeps overflow screens while one of them is open', () => {
    expect(
      focusMobileSecondaryItems({
        overflowActive: true,
        overflow,
        onSpaceRoute: true,
        memberStrip,
      }),
    ).toEqual(overflow);
  });

  it('hides the member strip on a space screen, including Messages', () => {
    expect(
      focusMobileSecondaryItems({
        overflowActive: false,
        overflow,
        onSpaceRoute: true,
        memberStrip,
      }),
    ).toEqual([]);
  });

  it('keeps the member inbox strip outside a space', () => {
    expect(
      focusMobileSecondaryItems({
        overflowActive: false,
        overflow,
        onSpaceRoute: false,
        memberStrip,
      }),
    ).toEqual(memberStrip);
  });
});

describe('focusNounTabLabel', () => {
  it('uses the space naming choice', () => {
    expect(focusNounTabLabel('space', '', nounLabels)).toBe('Space');
    expect(focusNounTabLabel('community', '', nounLabels)).toBe('Community');
    expect(focusNounTabLabel('organisation', '', nounLabels)).toBe(
      'Organisation',
    );
    expect(focusNounTabLabel('ecosystem', '', nounLabels)).toBe('Ecosystem');
  });

  it('uses the custom word when the choice is other', () => {
    expect(focusNounTabLabel('other', 'Collective', nounLabels)).toBe(
      'Collective',
    );
    expect(focusNounTabLabel('other', '   ', nounLabels)).toBe('Other');
  });
});
