import { describe, expect, it } from 'vitest';

import {
  isTabVisible,
  landingFallback,
  landingTab,
  mobileHiddenTabs,
  screenOfTab,
  spaceAllowedTabs,
  spaceTabs,
  tabOfScreen,
  visibleNavKeys,
  type NavAvailability,
  type Tab,
} from '..';

// The Space's default order, limited to what white-label serves. Calendar and
// Ecosystem are off for a Space that never turned them on, as in the main app.
const DEFAULT_ORDER = [
  'overview',
  'energy',
  'compass',
  'coherence',
  'quests',
  'agreements',
  'treasury',
  'pipeline',
  'members',
  'memory',
];

// Every Space screen listed, in a custom order (so none is default-hidden).
const FULL_ORDER = [
  'members',
  'overview',
  'agreements',
  'treasury',
  'coherence',
  'energy',
  'pipeline',
  'memory',
  'calendar',
  'ecosystem-navigation',
  'context',
  'wallet',
  'messages',
  'quests',
];

const ALL: NavAvailability = {
  energy: true,
  coherence: true,
  pipeline: true,
  memory: true,
};

describe('no client tabs: the Space decides', () => {
  it('no saved layout: the default order', () => {
    expect(spaceAllowedTabs(null)).toEqual(DEFAULT_ORDER);
    expect(spaceAllowedTabs(undefined)).toEqual(DEFAULT_ORDER);
    expect(spaceAllowedTabs({})).toEqual(DEFAULT_ORDER);
    expect(spaceTabs(undefined, null)).toEqual(DEFAULT_ORDER);
  });

  it('a saved layout: its order, minus what the Space hides', () => {
    expect(
      spaceAllowedTabs({ order: FULL_ORDER, hidden: ['treasury', 'calendar'] }),
    ).toEqual([
      'members',
      'overview',
      'agreements',
      'coherence',
      'energy',
      'pipeline',
      'memory',
      'ecosystem-navigation',
      'compass',
      'wallet',
      'messages',
      'quests',
    ]);
  });

  it('a screen listed in the saved order opts in; one left out stays off', () => {
    const withCalendar = spaceAllowedTabs({ order: ['overview', 'calendar'] });
    expect(withCalendar).toContain('calendar');
    expect(withCalendar).not.toContain('ecosystem-navigation');
    expect(spaceAllowedTabs({ order: ['members', 'overview'] })).not.toContain(
      'calendar',
    );
  });

  it('messages: in the Space position when its order lists it, off by default and when hidden', () => {
    // The main app hides Messages unless the saved order lists it.
    expect(spaceAllowedTabs(null)).not.toContain('messages');
    expect(spaceAllowedTabs({ order: FULL_ORDER })).toContain('messages');
    const hidden = { order: FULL_ORDER, hidden: ['messages'] };
    expect(spaceAllowedTabs(hidden)).not.toContain('messages');
    expect(isTabVisible(spaceTabs(undefined, hidden), 'messages')).toBe(false);
    // The screen key is the tab id: no alias.
    expect(tabOfScreen('messages')).toBe('messages');
    expect(screenOfTab('messages')).toBe('messages');
  });

  it('wallet: in the Space position when its order lists it, off by default and when hidden', () => {
    // The main app hides Wallet unless the saved order lists it.
    expect(spaceAllowedTabs(null)).not.toContain('wallet');
    expect(spaceAllowedTabs({ order: ['overview', 'members'] })).not.toContain(
      'wallet',
    );
    const shown = spaceAllowedTabs({
      order: ['overview', 'wallet', 'members'],
    });
    // The main app fills in the screens a saved order leaves out, so only the
    // relative position is fixed.
    expect(shown.indexOf('overview')).toBeLessThan(shown.indexOf('wallet'));
    expect(shown.indexOf('wallet')).toBeLessThan(shown.indexOf('members'));
    expect(spaceAllowedTabs({ order: FULL_ORDER })).toContain('wallet');
    // Hidden by the Space: gone from the menu and from the 404 list.
    const hidden = { order: FULL_ORDER, hidden: ['wallet'] };
    expect(spaceAllowedTabs(hidden)).not.toContain('wallet');
    expect(isTabVisible(spaceTabs(undefined, hidden), 'wallet')).toBe(false);
    // The screen key is the tab id: no alias.
    expect(tabOfScreen('wallet')).toBe('wallet');
    expect(screenOfTab('wallet')).toBe('wallet');
  });

  it('compass: the Space screen `context` is the `compass` tab, in its position', () => {
    const tabs = spaceAllowedTabs({ order: FULL_ORDER });
    // The tab id is the URL segment; the screen key never reaches the menu.
    expect(tabs).not.toContain('context');
    expect(tabs.indexOf('compass')).toBe(
      tabs.indexOf('ecosystem-navigation') + 1,
    );
    expect(spaceAllowedTabs(null).slice(0, 3)).toEqual([
      'overview',
      'energy',
      'compass',
    ]);
    // Hidden by the Space under its screen key: gone from the menu and the 404 list.
    expect(spaceAllowedTabs({ hidden: ['context'] })).not.toContain('compass');
    expect(
      isTabVisible(spaceTabs(undefined, { hidden: ['context'] }), 'compass'),
    ).toBe(false);
    expect(isTabVisible(spaceTabs(undefined, null), 'compass')).toBe(true);
    // Hiding `compass` (not a screen key) hides nothing.
    expect(spaceAllowedTabs({ hidden: ['compass'] })).toContain('compass');
  });

  it('a client listing compass shows it unless the Space hides it', () => {
    expect(spaceTabs(['compass', 'members'], null)).toEqual([
      'compass',
      'members',
    ]);
    expect(spaceTabs(['compass', 'members'], { hidden: ['context'] })).toEqual([
      'members',
    ]);
    // The screen key is not a tab id: a client listing `context` drops it.
    const raw = ['context', 'members'] as unknown as Tab[];
    expect(spaceTabs(raw, null)).toEqual(['members']);
  });

  it('quests: in the Space position when shown, gone when hidden', () => {
    expect(spaceAllowedTabs({ order: FULL_ORDER })).toEqual([
      'members',
      'overview',
      'agreements',
      'treasury',
      'coherence',
      'energy',
      'pipeline',
      'memory',
      'calendar',
      'ecosystem-navigation',
      'compass',
      'wallet',
      'messages',
      'quests',
    ]);
    // Saved first: first in the menu (the main app fills in the screens a
    // saved order leaves out).
    expect(
      spaceAllowedTabs({ order: ['quests', 'overview', 'members'] }).slice(
        0,
        2,
      ),
    ).toEqual(['quests', 'overview']);
    expect(spaceAllowedTabs({ hidden: ['quests'] })).not.toContain('quests');
    expect(
      isTabVisible(spaceTabs(undefined, { hidden: ['quests'] }), 'quests'),
    ).toBe(false);
  });

  it('a client listing quests shows it unless the Space hides it', () => {
    expect(spaceTabs(['quests', 'members'], null)).toEqual([
      'quests',
      'members',
    ]);
    expect(spaceTabs(['quests', 'members'], { hidden: ['quests'] })).toEqual([
      'members',
    ]);
  });

  it('rewards is never a menu tab', () => {
    expect(spaceAllowedTabs(null)).not.toContain('rewards');
    // `rewards` is no longer a Tab; a raw list (as a stale config) still drops it.
    const stale = ['rewards', 'overview'] as unknown as Tab[];
    expect(spaceTabs(stale, null)).toEqual(['overview']);
  });

  it('an invalid layout is the default (fail closed to the main-app default)', () => {
    const junk = { order: 'members', hidden: 5, labels: 7 } as never;
    expect(spaceAllowedTabs(junk)).toEqual(DEFAULT_ORDER);
    expect(spaceAllowedTabs({ order: ['bogus'], hidden: ['bogus'] })).toEqual(
      DEFAULT_ORDER,
    );
  });

  it('pipeline cannot be hidden by the Space list (its own switch decides)', () => {
    expect(
      spaceAllowedTabs({ order: FULL_ORDER, hidden: ['pipeline'] }),
    ).toContain('pipeline');
  });

  it('custom names do not change which tabs show', () => {
    expect(
      spaceAllowedTabs({ labels: { overview: { en: 'Home' } } } as never),
    ).toEqual(DEFAULT_ORDER);
  });

  it('every tab hidden: only pipeline is left (it has its own switch)', () => {
    expect(spaceAllowedTabs({ order: FULL_ORDER, hidden: FULL_ORDER })).toEqual(
      ['pipeline'],
    );
  });
});

describe('client tabs: the Space only takes away', () => {
  const layout = { order: FULL_ORDER, hidden: ['treasury', 'calendar'] };

  it('keeps the client order and drops what the Space hides', () => {
    expect(spaceTabs(['treasury', 'members', 'overview'], layout)).toEqual([
      'members',
      'overview',
    ]);
  });

  it('a list with nothing hidden is unchanged (same order)', () => {
    expect(spaceTabs(['members', 'overview'], layout)).toEqual([
      'members',
      'overview',
    ]);
  });

  it('adds nothing the client did not list', () => {
    expect(spaceTabs(['members'], null)).toEqual(['members']);
  });

  it('every listed tab hidden: none left', () => {
    expect(spaceTabs(['treasury', 'calendar'], layout)).toEqual([]);
  });

  it('a tab the Space leaves out by default is dropped from the list', () => {
    expect(spaceTabs(['calendar', 'members'], null)).toEqual(['members']);
  });
});

describe('landing', () => {
  it('the first tab the Space shows', () => {
    expect(landingTab(spaceTabs(undefined, { order: FULL_ORDER }))).toBe(
      'members',
    );
  });

  it('overview hidden: the landing is the next tab', () => {
    expect(landingTab(spaceTabs(undefined, { hidden: ['overview'] }))).toBe(
      'energy',
    );
    expect(
      landingTab(spaceTabs(['overview', 'members'], { hidden: ['overview'] })),
    ).toBe('members');
  });

  it('the first tab is not served by the Space: the first one that is', () => {
    const tabs = spaceTabs(undefined, null);
    const available = { ...ALL, energy: false, coherence: false };
    expect(landingFallback(['energy', ...tabs.slice(3)], available)).toBe(
      'quests',
    );
    expect(visibleNavKeys(tabs, available)).toEqual([
      'overview',
      'compass',
      'quests',
      'agreements',
      'treasury',
      'pipeline',
      'members',
      'memory',
    ]);
  });
});

describe('sections that follow a tab', () => {
  it('banking follows treasury, rewards follows overview', () => {
    const noTreasury = spaceTabs(undefined, { hidden: ['treasury'] });
    expect(isTabVisible(noTreasury, 'treasury')).toBe(false);
    expect(isTabVisible(noTreasury, 'banking')).toBe(false);
    expect(isTabVisible(spaceTabs(undefined, null), 'banking')).toBe(true);
    const noOverview = spaceTabs(undefined, { hidden: ['overview'] });
    expect(isTabVisible(noOverview, 'rewards')).toBe(false);
    expect(isTabVisible(spaceTabs(undefined, null), 'rewards')).toBe(true);
  });

  it('a hidden screen is not visible (the 404 and the menu share the list)', () => {
    const tabs = spaceTabs(undefined, { hidden: ['members'] });
    expect(isTabVisible(tabs, 'members')).toBe(false);
    expect(visibleNavKeys(tabs, ALL)).not.toContain('members');
  });
});

describe('hiddenMobile: only the mobile menu', () => {
  it('lists the Space mobile-hidden tabs and changes nothing else', () => {
    const layout = { order: FULL_ORDER, hiddenMobile: ['members', 'wallet'] };
    expect(mobileHiddenTabs(layout)).toEqual(['members', 'wallet']);
    expect(spaceTabs(undefined, layout)).toContain('members');
    expect(spaceTabs(['members', 'overview'], layout)).toEqual([
      'members',
      'overview',
    ]);
    expect(isTabVisible(spaceTabs(undefined, layout), 'members')).toBe(true);
  });

  it('a screen hidden on web is not also listed for mobile', () => {
    expect(
      mobileHiddenTabs({
        order: FULL_ORDER,
        hidden: ['members'],
        hiddenMobile: ['members', 'memory'],
      }),
    ).toEqual(['memory']);
  });

  it('no saved layout: the main-app default (Compass and Memory off on mobile)', () => {
    expect(mobileHiddenTabs(null)).toEqual(['compass', 'memory']);
  });

  it('compass hidden on mobile under its screen key', () => {
    const layout = { order: FULL_ORDER, hiddenMobile: ['context'] };
    expect(mobileHiddenTabs(layout)).toEqual(['compass']);
    expect(spaceTabs(undefined, layout)).toContain('compass');
  });
});
