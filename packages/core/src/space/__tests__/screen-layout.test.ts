import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPACE_SCREEN_ORDER,
  moveVisibleOverviewSection,
  moveVisibleSpaceScreen,
  normalizeSpaceScreenLayout,
  resolveSpaceScreenOrder,
  setSpaceOverviewHidden,
  setSpaceScreenHidden,
  spaceScreenEditorKeys,
  SPACE_OVERVIEW_SECTION_KEYS,
  visibleOverviewSections,
} from '../screen-layout';

describe('resolveSpaceScreenOrder', () => {
  it('uses the default order when nothing is saved', () => {
    expect(resolveSpaceScreenOrder(undefined)).toEqual([
      ...DEFAULT_SPACE_SCREEN_ORDER,
    ]);
    expect(resolveSpaceScreenOrder([])).toEqual([
      ...DEFAULT_SPACE_SCREEN_ORDER,
    ]);
  });

  it('keeps a saved order and slots missing screens back into the default sequence', () => {
    expect(resolveSpaceScreenOrder(['members', 'overview'])).toEqual([
      'members',
      'overview',
      'energy',
      'context',
      'coherence',
      'calendar',
      'quests',
      'pipeline',
      'agreements',
      'treasury',
      'memory',
    ]);
  });

  it('drops unknown keys and duplicates', () => {
    expect(
      resolveSpaceScreenOrder(['overview', 'overview', 'nope', 'quests']),
    ).toEqual([
      'overview',
      'energy',
      'context',
      'coherence',
      'calendar',
      'quests',
      'pipeline',
      'agreements',
      'treasury',
      'members',
      'memory',
    ]);
  });
});

describe('normalizeSpaceScreenLayout', () => {
  it('shows the banner unless this space turned it off', () => {
    expect(normalizeSpaceScreenLayout(undefined).showBanner).toBe(true);
    expect(normalizeSpaceScreenLayout({}).showBanner).toBe(true);
    expect(normalizeSpaceScreenLayout({ showBanner: false }).showBanner).toBe(
      false,
    );
  });

  it('can hide overview and never hides pipeline', () => {
    expect(
      normalizeSpaceScreenLayout({
        hidden: ['overview', 'pipeline', 'agreements', 'agreements', 'nope'],
      }).hidden,
    ).toEqual(['overview', 'agreements']);
  });
});

describe('spaceScreenEditorKeys', () => {
  it('lists pipeline even when energy and memory are off', () => {
    expect(
      spaceScreenEditorKeys({
        energyEnabled: false,
        memoryEnabled: false,
      }),
    ).toEqual([
      'overview',
      'context',
      'coherence',
      'calendar',
      'quests',
      'pipeline',
      'agreements',
      'treasury',
      'members',
    ]);
  });
});

describe('moveVisibleSpaceScreen', () => {
  it('reorders visible screens and leaves gated screens in place', () => {
    const next = moveVisibleSpaceScreen(
      DEFAULT_SPACE_SCREEN_ORDER,
      spaceScreenEditorKeys({
        order: DEFAULT_SPACE_SCREEN_ORDER,
        energyEnabled: false,
        memoryEnabled: false,
      }),
      'context',
      -1,
    );
    expect(next.slice(0, 4)).toEqual([
      'context',
      'energy',
      'overview',
      'coherence',
    ]);
  });
});

describe('setSpaceScreenHidden', () => {
  it('hides and shows a screen, including overview', () => {
    const hidden = setSpaceScreenHidden([], 'treasury', true);
    expect(hidden).toEqual(['treasury']);
    expect(setSpaceScreenHidden(hidden, 'treasury', false)).toEqual([]);
    expect(setSpaceScreenHidden([], 'overview', true)).toEqual(['overview']);
    expect(setSpaceScreenHidden(['overview'], 'pipeline', true)).toEqual([
      'overview',
    ]);
  });
});

describe('overview sections inside screen layout', () => {
  it('shows every section when nothing is saved', () => {
    expect(visibleOverviewSections(undefined)).toEqual([
      ...SPACE_OVERVIEW_SECTION_KEYS,
    ]);
    expect(normalizeSpaceScreenLayout({}).overview.hidden).toEqual([]);
  });

  it('keeps a saved order and drops unknown section keys', () => {
    expect(
      visibleOverviewSections({
        overview: {
          order: ['treasury', 'around', 'nope'],
          hidden: ['calendar', 'calendar', 'signals'],
        },
      }),
    ).toEqual([
      'treasury',
      'around',
      'needs',
      'quarter',
      'activity',
      'governance',
      'ecosystem',
    ]);
  });

  it('moves and hides a section without a new column', () => {
    const order = moveVisibleOverviewSection(
      SPACE_OVERVIEW_SECTION_KEYS,
      'treasury',
      -1,
    );
    expect(order.slice(-2)).toEqual(['treasury', 'ecosystem']);
    expect(setSpaceOverviewHidden([], 'needs', true)).toEqual(['needs']);
  });
});
