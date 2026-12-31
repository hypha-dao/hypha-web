import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CORE_CONTRIBUTORS_OVERVIEW_AFTER,
  DEFAULT_OVERVIEW_HIDDEN_SECTIONS,
  DEFAULT_OVERVIEW_HIDDEN_MOBILE_SECTIONS,
  DEFAULT_OVERVIEW_ORDER,
  DEFAULT_OVERVIEW_RAIL_SECTIONS,
  DEFAULT_OVERVIEW_VISIBLE_SECTIONS,
  DEFAULT_SPACE_SCREEN_ORDER,
  defaultNewSpaceScreenLayout,
  enableOverviewSectionAfter,
  enableOverviewSectionOnSpaceScreenLayout,
  isOverviewSectionAtCatalogTail,
  showOverviewSectionAfter,
  EXISTING_SPACE_OVERVIEW_OPT_IN_SECTIONS,
  isBlankSpaceScreenLayout,
  LEGACY_DEFAULT_HIDDEN_MOBILE_SCREENS,
  NEW_SPACE_OVERVIEW_HIDDEN_SECTIONS,
  NEW_SPACE_OVERVIEW_VISIBLE_SECTIONS,
  moveVisibleOverviewSection,
  moveVisibleSpaceScreen,
  normalizeSpaceOverviewLayout,
  normalizeSpaceScreenLayout,
  resolveSpaceOverviewLabel,
  resolveSpaceScreenLabel,
  sanitizeSpaceOverviewLabels,
  resolveSpaceScreenOrder,
  sanitizeSpaceScreenHiddenMobile,
  sanitizeSpaceScreenLabels,
  setSpaceOverviewHidden,
  setSpaceOverviewHiddenMobile,
  setSpaceOverviewRail,
  setSpaceScreenHidden,
  setSpaceScreenHiddenMobile,
  shouldShowOverviewPeopleTitle,
  SPACE_OVERVIEW_SECTION_KEYS,
  spaceScreenEditorKeys,
  spaceScreenShowsBanner,
  overviewOpeningLoads,
  visibleOverviewMainSections,
  visibleOverviewRailSections,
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
      'ecosystem-navigation',
      'coherence',
      'wallet',
      'messages',
      'quests',
      'agreements',
      'treasury',
      'pipeline',
      'task-board',
      'memory',
      'calendar',
    ]);
  });

  it('drops unknown keys and duplicates', () => {
    expect(
      resolveSpaceScreenOrder(['overview', 'overview', 'nope', 'quests']),
    ).toEqual([
      'overview',
      'energy',
      'context',
      'ecosystem-navigation',
      'coherence',
      'wallet',
      'messages',
      'quests',
      'agreements',
      'treasury',
      'pipeline',
      'task-board',
      'members',
      'memory',
      'calendar',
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

  it('hides the banner on mobile by default and keeps Compass/Memory mobile-only hides', () => {
    const blank = normalizeSpaceScreenLayout(undefined);
    expect(blank.showBannerMobile).toBe(false);
    expect(blank.hiddenMobile).toEqual(['context', 'memory']);
    expect(
      spaceScreenShowsBanner(
        { showBanner: true, showBannerMobile: false },
        { mobile: true },
      ),
    ).toBe(false);
    expect(
      spaceScreenShowsBanner(
        { showBanner: false, showBannerMobile: true },
        { mobile: true },
      ),
    ).toBe(false);
    expect(
      sanitizeSpaceScreenHiddenMobile(
        ['messages', 'calendar', 'nope'],
        ['calendar'],
      ),
    ).toEqual(['messages']);
    expect(
      setSpaceScreenHiddenMobile(['messages'], [], 'calendar', true),
    ).toEqual(['messages', 'calendar']);
    expect(
      setSpaceScreenHiddenMobile(
        ['messages', 'calendar'],
        ['calendar'],
        'calendar',
        false,
      ),
    ).toEqual(['messages']);
  });

  it('keeps existing spaces on the Visibility-sheet menu until they save a layout', () => {
    expect(normalizeSpaceScreenLayout(undefined).hidden).toEqual([
      'wallet',
      'messages',
      'ecosystem-navigation',
      'calendar',
    ]);
    expect(normalizeSpaceScreenLayout({}).hidden).toEqual([
      'wallet',
      'messages',
      'ecosystem-navigation',
      'calendar',
    ]);
    expect(visibleOverviewSections(undefined)).toEqual([
      ...DEFAULT_OVERVIEW_VISIBLE_SECTIONS,
    ]);
  });

  it('does not unlock newer screens from a partial saved layout', () => {
    expect(
      normalizeSpaceScreenLayout({
        showBanner: false,
        overview: { rail: ['activity'] },
      }).hidden,
    ).toEqual(['wallet', 'messages', 'ecosystem-navigation', 'calendar']);

    expect(
      normalizeSpaceScreenLayout({
        order: [
          'overview',
          'context',
          'coherence',
          'quests',
          'agreements',
          'treasury',
          'members',
        ],
        hidden: ['calendar'],
      }).hidden,
    ).toEqual(['calendar', 'wallet', 'messages', 'ecosystem-navigation']);
  });

  it('keeps newer screens on when a space saved them in order', () => {
    expect(
      normalizeSpaceScreenLayout({
        order: [
          'overview',
          'context',
          'ecosystem-navigation',
          'coherence',
          'wallet',
          'messages',
          'quests',
          'calendar',
        ],
        hidden: [],
      }).hidden,
    ).toEqual([]);
  });

  it('starts a new space with Core contributors on after the stats cards', () => {
    const layout = defaultNewSpaceScreenLayout();
    expect(layout.showBanner).toBe(true);
    expect(layout.showBannerMobile).toBe(false);
    expect(layout.hidden).toEqual([
      'ecosystem-navigation',
      'calendar',
      'wallet',
      'messages',
      'memory',
    ]);
    expect(layout.hiddenMobile).toEqual(['context']);
    expect(NEW_SPACE_OVERVIEW_VISIBLE_SECTIONS).toEqual([
      'people',
      'mission',
      'stats',
      'core-contributors',
      'quests',
      'top-signals',
      'ask',
      'upcoming-calls',
      'liquid-treasury',
    ]);
    expect(visibleOverviewSections(layout)).toEqual([
      ...NEW_SPACE_OVERVIEW_VISIBLE_SECTIONS,
    ]);
    expect(layout.overview.order).toEqual([...DEFAULT_OVERVIEW_ORDER]);
    expect(layout.overview.hidden).toEqual([
      ...NEW_SPACE_OVERVIEW_HIDDEN_SECTIONS,
    ]);
    expect(layout.overview.hidden).not.toContain('core-contributors');
    expect(layout.overview.rail).toEqual([...DEFAULT_OVERVIEW_RAIL_SECTIONS]);
    expect(layout.overview.hiddenMobile).toEqual([
      ...DEFAULT_OVERVIEW_HIDDEN_MOBILE_SECTIONS,
    ]);
    expect(visibleOverviewMainSections(layout)).toEqual([
      'people',
      'mission',
      'stats',
      'core-contributors',
      'quests',
      'top-signals',
      'ask',
    ]);
    expect(visibleOverviewRailSections(layout)).toEqual([
      'upcoming-calls',
      'liquid-treasury',
    ]);
    expect(visibleOverviewMainSections(layout, { mobile: true })).toEqual([
      'people',
      'mission',
      'stats',
      'core-contributors',
      'quests',
      'top-signals',
      'ask',
    ]);
    expect(visibleOverviewRailSections(layout, { mobile: true })).toEqual([
      'upcoming-calls',
      'liquid-treasury',
    ]);
    expect(
      visibleOverviewMainSections(layout)[
        visibleOverviewMainSections(layout).indexOf('stats') + 1
      ],
    ).toBe('core-contributors');
  });

  it('gives blank and unconfigured spaces the shared default overview layout', () => {
    const blank = normalizeSpaceScreenLayout(undefined);
    expect(blank.overview.order).toEqual([...DEFAULT_OVERVIEW_ORDER]);
    expect(blank.overview.rail).toEqual([...DEFAULT_OVERVIEW_RAIL_SECTIONS]);
    expect(blank.overview.hidden).toEqual([
      ...DEFAULT_OVERVIEW_HIDDEN_SECTIONS,
    ]);
    expect(blank.overview.hiddenMobile).toEqual([
      ...DEFAULT_OVERVIEW_HIDDEN_MOBILE_SECTIONS,
    ]);
    expect(visibleOverviewMainSections(blank)).toEqual([
      'people',
      'mission',
      'stats',
      'quests',
      'top-signals',
      'ask',
    ]);
    expect(visibleOverviewRailSections(blank)).toEqual([
      'upcoming-calls',
      'liquid-treasury',
    ]);
    expect(visibleOverviewMainSections(blank, { mobile: true })).toEqual([
      'people',
      'mission',
      'stats',
      'quests',
      'top-signals',
      'ask',
    ]);
    expect(visibleOverviewRailSections(blank, { mobile: true })).toEqual([
      'upcoming-calls',
      'liquid-treasury',
    ]);
    expect(
      overviewOpeningLoads([
        ...visibleOverviewMainSections(blank, { mobile: true }),
        ...visibleOverviewRailSections(blank, { mobile: true }),
      ]),
    ).toEqual({ catalog: false, documents: false, treasury: false });
    expect(
      overviewOpeningLoads(['people', 'needs', 'treasury', 'activity']),
    ).toEqual({ catalog: true, documents: true, treasury: true });
    // Saved screens but no overview → same shared dashboard defaults.
    const partial = normalizeSpaceScreenLayout({
      hidden: ['calendar'],
    });
    expect(partial.overview.rail).toEqual([...DEFAULT_OVERVIEW_RAIL_SECTIONS]);
    // Empty overview `{}` is unset → same shared defaults.
    expect(normalizeSpaceScreenLayout({ overview: {} }).overview.rail).toEqual([
      ...DEFAULT_OVERVIEW_RAIL_SECTIONS,
    ]);
    expect(visibleOverviewMainSections({ overview: {} })).toEqual([
      'people',
      'mission',
      'stats',
      'quests',
      'top-signals',
      'ask',
    ]);
    // Explicit empty rail stays empty (a saved choice).
    expect(
      normalizeSpaceScreenLayout({ overview: { rail: [] } }).overview.rail,
    ).toEqual([]);
    // Dashboard reads raw screenLayout — missing overview must still apply
    // the shared side-panel default.
    expect(visibleOverviewRailSections(undefined)).toEqual([
      'upcoming-calls',
      'liquid-treasury',
    ]);
    expect(
      visibleOverviewRailSections({
        hidden: ['wallet'],
      }),
    ).toEqual(['upcoming-calls', 'liquid-treasury']);
    expect(visibleOverviewRailSections({ overview: {} })).toEqual([
      'upcoming-calls',
      'liquid-treasury',
    ]);
    expect(visibleOverviewRailSections({ overview: { rail: [] } })).toEqual([]);
  });

  it('can hide overview, and never stores pipeline or the task board as hidden', () => {
    expect(
      normalizeSpaceScreenLayout({
        hidden: [
          'overview',
          'pipeline',
          'task-board',
          'agreements',
          'agreements',
          'nope',
        ],
      }).hidden,
    ).toEqual([
      'overview',
      'agreements',
      'wallet',
      'messages',
      'ecosystem-navigation',
      'calendar',
    ]);
  });
});

describe('spaceScreenEditorKeys', () => {
  it('lists pipeline and the task board even when energy and memory are off', () => {
    expect(
      spaceScreenEditorKeys({
        energyEnabled: false,
        memoryEnabled: false,
      }),
    ).toEqual([
      'overview',
      'context',
      'ecosystem-navigation',
      'coherence',
      'wallet',
      'messages',
      'quests',
      'agreements',
      'treasury',
      'pipeline',
      'task-board',
      'members',
      'calendar',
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
      'ecosystem-navigation',
    ]);
  });
});

describe('setSpaceScreenHidden', () => {
  it('hides overview and leaves pipeline and the task board on their own switches', () => {
    const hidden = setSpaceScreenHidden([], 'treasury', true);
    expect(hidden).toEqual(['treasury']);
    expect(setSpaceScreenHidden(hidden, 'treasury', false)).toEqual([]);
    expect(setSpaceScreenHidden([], 'overview', true)).toEqual(['overview']);
    expect(setSpaceScreenHidden(['overview'], 'pipeline', true)).toEqual([
      'overview',
    ]);
    expect(setSpaceScreenHidden(['overview'], 'task-board', true)).toEqual([
      'overview',
    ]);
  });
});

describe('overview sections inside screen layout', () => {
  it('keeps the shared default sections on when nothing is saved', () => {
    expect(visibleOverviewSections(undefined)).toEqual([
      ...DEFAULT_OVERVIEW_VISIBLE_SECTIONS,
    ]);
    expect(normalizeSpaceScreenLayout({}).overview.hidden).toEqual([
      ...DEFAULT_OVERVIEW_HIDDEN_SECTIONS,
    ]);
    expect(normalizeSpaceOverviewLayout(undefined).order).toEqual([
      ...DEFAULT_OVERVIEW_ORDER,
    ]);
    expect(normalizeSpaceOverviewLayout({}).rail).toEqual([
      ...DEFAULT_OVERVIEW_RAIL_SECTIONS,
    ]);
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
      'people',
      'treasury',
      'around',
      'ask',
      'needs',
      'quarter',
      'activity',
      'governance',
      'ecosystem',
      'token-holdings',
    ]);
  });

  it('drops a retired calendar overview widget from saved layouts', () => {
    const overview = normalizeSpaceOverviewLayout({
      order: ['people', 'calendar', 'treasury'],
      hidden: ['calendar'],
      rail: ['calendar', 'upcoming-calls'],
      labels: { calendar: { en: 'Agenda' } } as Parameters<
        typeof sanitizeSpaceOverviewLabels
      >[0],
    });
    expect(overview.order).not.toContain('calendar');
    expect(overview.hidden).not.toContain('calendar');
    expect(overview.rail).not.toContain('calendar');
    expect(overview.labels).not.toHaveProperty('calendar');
    expect(
      visibleOverviewSections({
        overview: {
          order: ['people', 'calendar', 'mission'],
          hidden: [],
          rail: ['calendar'],
        },
      }),
    ).not.toContain('calendar');
    expect(
      visibleOverviewRailSections({
        overview: { rail: ['calendar', 'upcoming-calls'] },
      }),
    ).not.toContain('calendar');
  });

  it('moves and hides a section without a new column', () => {
    const order = moveVisibleOverviewSection(
      SPACE_OVERVIEW_SECTION_KEYS,
      'treasury',
      -1,
    );
    expect(order.slice(7, 11)).toEqual([
      'governance',
      'treasury',
      'ecosystem',
      'token-holdings',
    ]);
    expect(setSpaceOverviewHidden([], 'needs', true)).toEqual(['needs']);
  });

  it('puts visible sections on the right rail and leaves the rest in main', () => {
    expect(normalizeSpaceScreenLayout({}).overview.rail).toEqual([
      ...DEFAULT_OVERVIEW_RAIL_SECTIONS,
    ]);
    expect(normalizeSpaceScreenLayout({}).overview.hiddenMobile).toEqual([
      ...DEFAULT_OVERVIEW_HIDDEN_MOBILE_SECTIONS,
    ]);
    expect(
      visibleOverviewMainSections(
        {
          overview: {
            hiddenMobile: ['ask', 'treasury'],
          },
        },
        { mobile: true },
      ),
    ).not.toContain('ask');
    expect(
      visibleOverviewMainSections({
        overview: {
          hiddenMobile: ['ask', 'treasury'],
        },
      }),
    ).toContain('ask');
    expect(setSpaceOverviewHiddenMobile([], ['needs'], 'ask', true)).toEqual([
      'ask',
    ]);
    expect(
      setSpaceOverviewHiddenMobile(['ask'], ['needs'], 'ask', false),
    ).toEqual([]);
    // Web-hidden keys are dropped from mobile-only list.
    expect(setSpaceOverviewHiddenMobile(['ask'], ['ask'], 'ask', true)).toEqual(
      [],
    );
    const layout = {
      overview: {
        hidden: ['needs', 'signals', 'quarter', 'governance', 'ecosystem'],
        // Membership only — display order follows overview.order (around
        // before activity), not this array's sequence.
        rail: ['activity', 'calendar', 'around', 'nope', 'activity'],
      },
    };
    expect(visibleOverviewRailSections(layout)).toEqual(['around', 'activity']);
    expect(visibleOverviewMainSections(layout)).toEqual([
      'people',
      'ask',
      'treasury',
      'token-holdings',
    ]);
    expect(setSpaceOverviewRail(['activity'], 'quests', true)).toEqual([
      'activity',
      'quests',
    ]);
    expect(
      setSpaceOverviewRail(['activity', 'quests'], 'activity', false),
    ).toEqual(['quests']);
  });

  it('keeps rail tile order aligned with overview order', () => {
    const layout = {
      overview: {
        order: [
          'people',
          'needs',
          'around',
          'ask',
          'signals',
          'activity',
          'governance',
          'ecosystem',
          'treasury',
          'token-holdings',
          'quarter',
        ],
        rail: ['signals', 'people', 'needs'],
        hidden: ['quarter'],
      },
    };
    // people is first in order and on the rail → first in the right panel.
    expect(visibleOverviewRailSections(layout)).toEqual([
      'people',
      'needs',
      'signals',
    ]);
  });

  it('puts a section on the rail or main, never both', () => {
    const layout = {
      overview: {
        rail: ['needs', 'treasury'],
        hidden: ['quarter'],
      },
    };
    expect(visibleOverviewMainSections(layout)).not.toContain('treasury');
    expect(visibleOverviewRailSections(layout)).toContain('treasury');
    expect(visibleOverviewMainSections(layout)).toEqual([
      'people',
      'around',
      'ask',
      'signals',
      'activity',
      'governance',
      'ecosystem',
      'token-holdings',
    ]);
  });

  it('hides the rail when every rail section is also hidden', () => {
    expect(
      visibleOverviewRailSections({
        overview: {
          hidden: ['activity'],
          rail: ['activity'],
        },
      }),
    ).toEqual([]);
  });
});

describe('screen labels inside screen layout', () => {
  it('keeps a custom name per language and drops blanks', () => {
    expect(
      sanitizeSpaceScreenLabels({
        coherence: { en: '  Needs  ', de: '   ', xx: 'Nope' },
        nope: { en: 'Extra' },
        quests: { es: 'Misiones' },
      } as Parameters<typeof sanitizeSpaceScreenLabels>[0]),
    ).toEqual({
      coherence: { en: 'Needs' },
      quests: { es: 'Misiones' },
    });
  });

  it('uses this language, then any saved language, then the default name', () => {
    const labels = { coherence: { en: 'Needs', de: 'Bedarf' } };
    expect(resolveSpaceScreenLabel(labels, 'coherence', 'de', 'Signale')).toBe(
      'Bedarf',
    );
    expect(resolveSpaceScreenLabel(labels, 'coherence', 'fr', 'Signaux')).toBe(
      'Needs',
    );
    expect(
      resolveSpaceScreenLabel(undefined, 'coherence', 'en', 'Signals'),
    ).toBe('Signals');
  });

  it('stores names in the same layout object', () => {
    const layout = normalizeSpaceScreenLayout({
      overview: { hidden: ['needs'] },
      labels: { members: { en: 'People' } },
    });
    expect(layout.labels).toEqual({ members: { en: 'People' } });
    expect(layout.overview.hidden).toEqual([
      'needs',
      ...EXISTING_SPACE_OVERVIEW_OPT_IN_SECTIONS,
    ]);
    expect(layout.overview.labels).toEqual({});
    expect(normalizeSpaceScreenLayout({}).labels).toEqual({});
  });
});

describe('overview section titles', () => {
  it('keeps a custom title per language and drops blanks', () => {
    expect(
      sanitizeSpaceOverviewLabels({
        around: { en: '  Nearby  ', de: '   ', xx: 'Nope' },
        nope: { en: 'Extra' },
        ask: { es: 'Pregunta' },
      } as Parameters<typeof sanitizeSpaceOverviewLabels>[0]),
    ).toEqual({
      around: { en: 'Nearby' },
      ask: { es: 'Pregunta' },
    });
  });

  it('uses this language, then any saved language, then the dashboard title', () => {
    const labels = { needs: { en: 'Open items', de: 'Offen' } };
    expect(resolveSpaceOverviewLabel(labels, 'needs', 'de', 'Needs you')).toBe(
      'Offen',
    );
    expect(resolveSpaceOverviewLabel(labels, 'needs', 'fr', 'Needs you')).toBe(
      'Open items',
    );
    expect(
      resolveSpaceOverviewLabel(undefined, 'needs', 'en', 'Needs you'),
    ).toBe('Needs you');
  });

  it('stores section titles beside the overview order', () => {
    const layout = normalizeSpaceScreenLayout({
      overview: { labels: { signals: { en: 'Open signals' } } },
    });
    expect(layout.overview.labels).toEqual({
      signals: { en: 'Open signals' },
    });
  });
});

describe('SPACE_OVERVIEW_SECTION_KEYS', () => {
  it('lists the original widgets then the new widgets as the insert sequence', () => {
    expect(SPACE_OVERVIEW_SECTION_KEYS).toEqual([
      'people',
      'around',
      'ask',
      'needs',
      'signals',
      'quarter',
      'activity',
      'governance',
      'ecosystem',
      'treasury',
      'token-holdings',
      'mission',
      'stats',
      'upcoming-calls',
      'quests',
      'top-signals',
      'liquid-treasury',
      'core-contributors',
    ]);
    expect(SPACE_OVERVIEW_SECTION_KEYS).toHaveLength(18);
    expect([...DEFAULT_OVERVIEW_ORDER].sort()).toEqual(
      [...SPACE_OVERVIEW_SECTION_KEYS].sort(),
    );
    expect(DEFAULT_OVERVIEW_VISIBLE_SECTIONS).toEqual([
      'people',
      'mission',
      'stats',
      'quests',
      'top-signals',
      'ask',
      'upcoming-calls',
      'liquid-treasury',
    ]);
    expect(DEFAULT_OVERVIEW_HIDDEN_SECTIONS).toEqual([
      'core-contributors',
      'around',
      'needs',
      'signals',
      'quarter',
      'activity',
      'governance',
      'ecosystem',
      'treasury',
      'token-holdings',
    ]);
    expect(DEFAULT_OVERVIEW_RAIL_SECTIONS).toEqual([
      'upcoming-calls',
      'liquid-treasury',
    ]);
  });
});

describe('core contributors default slot', () => {
  it('stays off on blank layouts, in the slot after the stats cards', () => {
    for (const options of [undefined, { mobile: true }]) {
      expect(visibleOverviewSections(undefined, options)).not.toContain(
        'core-contributors',
      );
      expect(visibleOverviewSections({}, options)).not.toContain(
        'core-contributors',
      );
      expect(visibleOverviewRailSections(undefined, options)).not.toContain(
        'core-contributors',
      );
    }
    expect(DEFAULT_OVERVIEW_ORDER.slice(0, 7)).toEqual([
      'people',
      'mission',
      'stats',
      'core-contributors',
      'quests',
      'top-signals',
      'ask',
    ]);
    expect(DEFAULT_OVERVIEW_HIDDEN_SECTIONS).toContain('core-contributors');
    expect(NEW_SPACE_OVERVIEW_HIDDEN_SECTIONS).not.toContain(
      'core-contributors',
    );
  });

  it('is on after the stats cards for a newly created space, web and mobile', () => {
    const layout = defaultNewSpaceScreenLayout();
    for (const options of [undefined, { mobile: true }]) {
      const main = visibleOverviewMainSections(layout, options);
      expect(main[main.indexOf('stats') + 1]).toBe('core-contributors');
      expect(visibleOverviewRailSections(layout, options)).not.toContain(
        'core-contributors',
      );
    }
  });

  it('slots a missing Core contributors key after stats, not at the catalog tail', () => {
    const order = normalizeSpaceOverviewLayout({
      order: ['people', 'mission', 'stats', 'ask'],
    }).order;
    expect(order[order.indexOf('stats') + 1]).toBe('core-contributors');
    expect(order[order.length - 1]).not.toBe('core-contributors');
    expect(
      visibleOverviewSections({
        overview: { order: ['people', 'mission', 'stats', 'ask'] },
      }),
    ).not.toContain('core-contributors');
  });

  it('leaves a saved layout alone: off until listed, then in its saved slot', () => {
    const saved = { overview: { order: ['people', 'mission', 'stats'] } };
    expect(visibleOverviewSections(saved)).not.toContain('core-contributors');
    const optedIn = {
      overview: { order: ['core-contributors', 'people', 'mission', 'stats'] },
    };
    // Its saved slot (first) wins over the default slot after stats.
    expect(visibleOverviewSections(optedIn)[0]).toBe('core-contributors');
  });
});

describe('enableOverviewSectionAfter', () => {
  const after = CORE_CONTRIBUTORS_OVERVIEW_AFTER;

  function visibleMain(
    overview: ReturnType<typeof enableOverviewSectionAfter>,
  ) {
    return visibleOverviewMainSections({ overview });
  }

  it('turns Core contributors on after the stats cards for an unset overview', () => {
    const overview = enableOverviewSectionAfter(
      undefined,
      'core-contributors',
      after,
    );
    const main = visibleMain(overview);
    expect(main[main.indexOf('stats') + 1]).toBe('core-contributors');
    expect(main).toEqual([
      'people',
      'mission',
      'stats',
      'core-contributors',
      'quests',
      'top-signals',
      'ask',
    ]);
    expect(visibleOverviewRailSections({ overview })).toEqual([
      ...DEFAULT_OVERVIEW_RAIL_SECTIONS,
    ]);
    expect(visibleOverviewSections({ overview })).not.toContain('around');
  });

  it('inserts after stats in a saved order that never listed it', () => {
    const overview = enableOverviewSectionAfter(
      { order: ['people', 'mission', 'stats', 'quests', 'top-signals'] },
      'core-contributors',
      after,
    );
    expect(overview.order).toEqual([
      'people',
      'mission',
      'stats',
      'core-contributors',
      'quests',
      'top-signals',
    ]);
    expect(visibleOverviewSections({ overview })).toContain(
      'core-contributors',
    );
  });

  it('falls back to mission, then people, when stats is missing', () => {
    expect(
      enableOverviewSectionAfter(
        { order: ['people', 'mission', 'quests'] },
        'core-contributors',
        after,
      ).order,
    ).toEqual(['people', 'mission', 'core-contributors', 'quests']);
    expect(
      enableOverviewSectionAfter(
        { order: ['people', 'quests'] },
        'core-contributors',
        after,
      ).order,
    ).toEqual(['people', 'core-contributors', 'quests']);
  });

  it('keeps an already-visible saved slot and is otherwise a no-op', () => {
    const saved = {
      order: ['core-contributors', 'people', 'mission', 'stats'],
      hidden: ['around'],
      rail: ['upcoming-calls'],
      labels: { people: { en: 'Members' } },
    };
    const overview = enableOverviewSectionAfter(
      saved,
      'core-contributors',
      after,
    );
    expect(overview).toEqual({
      ...saved,
      hidden: ['around'],
      hiddenMobile: [],
    });
    expect(visibleOverviewSections({ overview })[0]).toBe('core-contributors');
  });

  it('unhides a listed widget without moving it', () => {
    const overview = enableOverviewSectionAfter(
      {
        order: ['people', 'core-contributors', 'stats'],
        hidden: ['core-contributors', 'around'],
        hiddenMobile: ['core-contributors'],
      },
      'core-contributors',
      after,
    );
    expect(overview.order).toEqual(['people', 'core-contributors', 'stats']);
    expect(overview.hidden).toEqual(['around']);
    expect(overview.hiddenMobile).toEqual([]);
  });

  it('does not put the widget on the rail when turning it on', () => {
    const overview = enableOverviewSectionAfter(
      { order: ['people', 'stats'], rail: ['upcoming-calls'] },
      'core-contributors',
      after,
    );
    expect(overview.rail).toEqual(['upcoming-calls']);
    expect(visibleOverviewRailSections({ overview })).not.toContain(
      'core-contributors',
    );
  });

  const optInExceptCore = EXISTING_SPACE_OVERVIEW_OPT_IN_SECTIONS.filter(
    (key) => key !== 'core-contributors',
  );

  it('turns Core contributors on for an empty overview ({}) without changing default hidden', () => {
    const saved = {};
    const before = normalizeSpaceOverviewLayout(saved);
    expect(visibleOverviewSections({ overview: before })).not.toContain(
      'core-contributors',
    );
    const overview = enableOverviewSectionAfter(
      saved,
      'core-contributors',
      after,
    );
    expect(overview.order).toEqual([...DEFAULT_OVERVIEW_ORDER]);
    expect(overview.hidden).toEqual(
      DEFAULT_OVERVIEW_HIDDEN_SECTIONS.filter(
        (key) => key !== 'core-contributors',
      ),
    );
    const afterNormalize = normalizeSpaceOverviewLayout(overview);
    expect(visibleOverviewSections({ overview: afterNormalize })).toContain(
      'core-contributors',
    );
    expect(afterNormalize.hidden.includes('core-contributors')).toBe(false);
  });

  it('keeps other opt-in widgets hidden when saved order is missing ({ rail: [] })', () => {
    const saved = { rail: [] as string[] };
    const before = normalizeSpaceOverviewLayout(saved);
    expect(before.hidden).toEqual(
      expect.arrayContaining([...EXISTING_SPACE_OVERVIEW_OPT_IN_SECTIONS]),
    );
    expect(visibleOverviewSections({ overview: before })).not.toContain(
      'core-contributors',
    );
    const overview = enableOverviewSectionAfter(
      saved,
      'core-contributors',
      after,
    );
    expect(overview.order).toEqual([...DEFAULT_OVERVIEW_ORDER]);
    expect(overview.hidden).toEqual(expect.arrayContaining(optInExceptCore));
    expect(overview.hidden).not.toContain('core-contributors');
    const afterNormalize = normalizeSpaceOverviewLayout(overview);
    expect(visibleOverviewSections({ overview: afterNormalize })).toContain(
      'core-contributors',
    );
    for (const key of optInExceptCore) {
      expect(
        visibleOverviewSections({ overview: afterNormalize }),
      ).not.toContain(key);
    }
  });

  it('merges existing-space opt-in into hidden when saved order is empty', () => {
    const overview = enableOverviewSectionAfter(
      { order: [] },
      'core-contributors',
      after,
    );
    expect(overview.order).toEqual([...DEFAULT_OVERVIEW_ORDER]);
    expect(overview.hidden).toEqual(expect.arrayContaining(optInExceptCore));
    expect(overview.hidden).not.toContain('core-contributors');
  });

  it('creates hidden from the existing-space opt-in set when order has no valid keys', () => {
    const overview = enableOverviewSectionAfter(
      { order: ['not-a-section'], hidden: ['around'] },
      'core-contributors',
      after,
    );
    expect(overview.hidden).toEqual(
      expect.arrayContaining(['around', ...optInExceptCore]),
    );
    expect(overview.hidden).not.toContain('core-contributors');
  });

  it('keeps explicit hidden and hiddenMobile on a full saved order', () => {
    const saved = {
      order: [...DEFAULT_OVERVIEW_ORDER],
      hidden: ['around', 'core-contributors'],
      hiddenMobile: ['ask'],
    };
    const overview = enableOverviewSectionAfter(
      saved,
      'core-contributors',
      after,
    );
    expect(overview.order).toEqual([...DEFAULT_OVERVIEW_ORDER]);
    expect(overview.hidden).toEqual(['around']);
    expect(overview.hiddenMobile).toEqual(['ask']);
  });
});

describe('showOverviewSectionAfter', () => {
  const after = CORE_CONTRIBUTORS_OVERVIEW_AFTER;

  it('inserts after stats when the saved order never listed the widget', () => {
    const overview = showOverviewSectionAfter(
      { order: ['people', 'mission', 'stats', 'quests', 'ask'] },
      'core-contributors',
      after,
    );
    expect(overview.order).toEqual([
      'people',
      'mission',
      'stats',
      'core-contributors',
      'quests',
      'ask',
    ]);
    expect(overview.hidden).not.toContain('core-contributors');
    expect(
      visibleOverviewMainSections({ overview })[
        visibleOverviewMainSections({ overview }).indexOf('stats') + 1
      ],
    ).toBe('core-contributors');
  });

  it('moves a catalog-tail auto-append (18/18 after liquid-treasury) after stats', () => {
    expect(
      isOverviewSectionAtCatalogTail(
        [...SPACE_OVERVIEW_SECTION_KEYS],
        'core-contributors',
      ),
    ).toBe(true);
    const overview = showOverviewSectionAfter(
      {
        order: [...SPACE_OVERVIEW_SECTION_KEYS],
        hidden: ['core-contributors'],
      },
      'core-contributors',
      after,
    );
    expect(overview.order[overview.order.indexOf('stats') + 1]).toBe(
      'core-contributors',
    );
    expect(overview.order[overview.order.length - 1]).not.toBe(
      'core-contributors',
    );
    expect(overview.hidden).not.toContain('core-contributors');
  });

  it('keeps an explicit reorder when turning the widget on', () => {
    const saved = {
      order: ['core-contributors', 'people', 'mission', 'stats', 'ask'],
      hidden: ['core-contributors'],
    };
    expect(
      isOverviewSectionAtCatalogTail(saved.order, 'core-contributors'),
    ).toBe(false);
    const overview = showOverviewSectionAfter(
      saved,
      'core-contributors',
      after,
    );
    expect(overview.order).toEqual(saved.order);
    expect(overview.hidden).not.toContain('core-contributors');
    expect(visibleOverviewMainSections({ overview })[0]).toBe(
      'core-contributors',
    );
  });

  it('keeps an explicit last slot when the predecessor is not the catalog predecessor', () => {
    const saved = {
      order: ['people', 'mission', 'stats', 'ask', 'core-contributors'],
      hidden: ['core-contributors'],
    };
    expect(
      isOverviewSectionAtCatalogTail(saved.order, 'core-contributors'),
    ).toBe(false);
    const overview = showOverviewSectionAfter(
      saved,
      'core-contributors',
      after,
    );
    expect(overview.order).toEqual(saved.order);
    expect(overview.hidden).not.toContain('core-contributors');
  });
});

describe('enableOverviewSectionOnSpaceScreenLayout', () => {
  const after = CORE_CONTRIBUTORS_OVERVIEW_AFTER;
  const targets = ['hypha-energy', 'hypha-platform'] as const;
  const optInExceptCore = EXISTING_SPACE_OVERVIEW_OPT_IN_SECTIONS.filter(
    (key) => key !== 'core-contributors',
  );

  function applyMigration(
    spaces: Record<
      string,
      Parameters<typeof enableOverviewSectionOnSpaceScreenLayout>[0]
    >,
  ) {
    const next = { ...spaces };
    for (const slug of targets) {
      if (Object.prototype.hasOwnProperty.call(next, slug)) {
        next[slug] = enableOverviewSectionOnSpaceScreenLayout(
          next[slug],
          'core-contributors',
          after,
        );
      }
    }
    return next;
  }

  it('writes hiddenMobile and showBannerMobile when the layout is blank ({})', () => {
    expect(isBlankSpaceScreenLayout({})).toBe(true);
    const before = normalizeSpaceScreenLayout({});
    expect(before.hiddenMobile).toEqual([
      ...LEGACY_DEFAULT_HIDDEN_MOBILE_SCREENS,
    ]);
    expect(before.showBannerMobile).toBe(false);
    expect(visibleOverviewSections(before)).not.toContain('core-contributors');

    const enabled = enableOverviewSectionOnSpaceScreenLayout(
      {},
      'core-contributors',
      after,
    );
    expect(enabled.hiddenMobile).toEqual([
      ...LEGACY_DEFAULT_HIDDEN_MOBILE_SCREENS,
    ]);
    expect(enabled.showBannerMobile).toBe(false);
    const afterLayout = normalizeSpaceScreenLayout(enabled);
    expect(afterLayout.hiddenMobile).toEqual([
      ...LEGACY_DEFAULT_HIDDEN_MOBILE_SCREENS,
    ]);
    expect(afterLayout.showBannerMobile).toBe(false);
    expect(visibleOverviewSections(afterLayout)).toContain('core-contributors');
  });

  it('keeps other opt-in widgets hidden for { overview: { rail: [] } }', () => {
    const saved = { overview: { rail: [] as string[] } };
    const before = normalizeSpaceScreenLayout(saved);
    expect(before.overview.hidden).toEqual(
      expect.arrayContaining([...EXISTING_SPACE_OVERVIEW_OPT_IN_SECTIONS]),
    );
    expect(visibleOverviewSections(before)).not.toContain('core-contributors');

    const enabled = enableOverviewSectionOnSpaceScreenLayout(
      saved,
      'core-contributors',
      after,
    );
    const afterLayout = normalizeSpaceScreenLayout(enabled);
    expect(afterLayout.overview.hidden).toEqual(
      expect.arrayContaining(optInExceptCore),
    );
    expect(afterLayout.overview.hidden).not.toContain('core-contributors');
    expect(visibleOverviewSections(afterLayout)).toContain('core-contributors');
    for (const key of optInExceptCore) {
      expect(visibleOverviewSections(afterLayout)).not.toContain(key);
    }
  });

  it('leaves non-blank top-level hiddenMobile and banner flags alone', () => {
    const saved = {
      hiddenMobile: ['calendar'] as string[],
      showBannerMobile: true,
      overview: { order: ['people', 'stats'] },
    };
    const enabled = enableOverviewSectionOnSpaceScreenLayout(
      saved,
      'core-contributors',
      after,
    );
    expect(enabled.hiddenMobile).toEqual(['calendar']);
    expect(enabled.showBannerMobile).toBe(true);
    expect(enabled.overview?.order).toEqual([
      'people',
      'stats',
      'core-contributors',
    ]);
  });

  it('is a no-op on rerun and never touches a third space', () => {
    const other = {
      overview: { order: ['people'] },
      hidden: ['wallet'],
    };
    const first = applyMigration({
      'hypha-energy': {},
      'hypha-platform': { overview: { rail: [] } },
      'other-space': other,
    });
    const second = applyMigration(first);
    expect(second['other-space']).toEqual(other);
    expect(second['hypha-energy']).toEqual(first['hypha-energy']);
    expect(second['hypha-platform']).toEqual(first['hypha-platform']);
    expect(
      visibleOverviewSections(
        normalizeSpaceScreenLayout(first['hypha-energy']),
      ),
    ).toContain('core-contributors');
    expect(
      visibleOverviewSections(
        normalizeSpaceScreenLayout(first['hypha-platform']),
      ),
    ).toContain('core-contributors');
  });

  it('the SQL migration only updates the two target slugs', () => {
    const sql = readFileSync(
      path.resolve(
        __dirname,
        '../../../../storage-postgres/migrations/0147_overview_core_contributors_hypha_spaces.sql',
      ),
      'utf8',
    );
    const live = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');
    expect(live).toContain("WHERE slug IN ('hypha-energy', 'hypha-platform')");
    expect(live.match(/WHERE slug IN/g)).toHaveLength(1);
    expect(live).not.toMatch(/UPDATE spaces[\s\S]*WHERE slug NOT IN/);
  });
});

describe('existing-space overview opt-in', () => {
  const legacyOrder = [
    'people',
    'around',
    'ask',
    'needs',
    'signals',
    'quarter',
    'activity',
    'calendar',
    'governance',
    'ecosystem',
    'treasury',
    'token-holdings',
  ] as const;

  it('keeps the new overview widgets off for a saved 12-key overview', () => {
    const overview = normalizeSpaceOverviewLayout({
      order: legacyOrder,
      hidden: ['calendar'],
    });
    expect(overview.hidden).toEqual([
      ...EXISTING_SPACE_OVERVIEW_OPT_IN_SECTIONS,
    ]);
    expect(
      visibleOverviewSections({
        overview: { order: legacyOrder, hidden: ['calendar'] },
      }),
    ).toEqual(legacyOrder.filter((key) => key !== 'calendar'));
  });

  it('turns one new widget on when saved order lists it and hidden does not', () => {
    expect(
      visibleOverviewSections({
        overview: {
          order: [...legacyOrder, 'quests'],
          hidden: ['calendar'],
        },
      }),
    ).toEqual([...legacyOrder.filter((key) => key !== 'calendar'), 'quests']);
  });

  it('expands a saved combined mission section into mission and stats in the same slot', () => {
    expect(
      visibleOverviewSections({
        overview: {
          order: [...legacyOrder, 'mission'],
          hidden: ['calendar'],
        },
      }),
    ).toEqual([
      ...legacyOrder.filter((key) => key !== 'calendar'),
      'mission',
      'stats',
    ]);
    const overview = normalizeSpaceOverviewLayout({
      order: ['people', 'mission', 'around'],
      hidden: [],
      rail: ['mission'],
      hiddenMobile: ['mission'],
    });
    expect(overview.order.slice(0, 5)).toEqual([
      'people',
      'mission',
      'stats',
      'core-contributors',
      'around',
    ]);
    expect(overview.rail).toEqual(['mission', 'stats']);
    expect(overview.hiddenMobile).toEqual(['mission', 'stats']);
    expect(overview.hidden).not.toContain('mission');
    expect(overview.hidden).not.toContain('stats');
  });

  it('keeps stats hidden when the combined mission section was hidden', () => {
    const overview = normalizeSpaceOverviewLayout({
      order: [...legacyOrder, 'mission'],
      hidden: ['mission'],
    });
    expect(overview.hidden).toContain('mission');
    expect(overview.hidden).toContain('stats');
    expect(
      visibleOverviewSections({
        overview: {
          order: [...legacyOrder, 'mission'],
          hidden: ['mission'],
        },
      }),
    ).not.toContain('mission');
    expect(
      visibleOverviewSections({
        overview: {
          order: [...legacyOrder, 'mission'],
          hidden: ['mission'],
        },
      }),
    ).not.toContain('stats');
  });

  it('does not reinsert stats when a layout already lists it separately', () => {
    const overview = normalizeSpaceOverviewLayout({
      order: ['stats', 'people', 'mission'],
      hidden: [],
    });
    expect(overview.order.filter((key) => key === 'stats')).toHaveLength(1);
    expect(overview.order.indexOf('stats')).toBeLessThan(
      overview.order.indexOf('mission'),
    );
    expect(overview.order[overview.order.indexOf('mission') + 1]).not.toBe(
      'stats',
    );
  });

  it('keeps a listed new widget off when it is also in hidden', () => {
    expect(
      visibleOverviewSections({
        overview: {
          order: [...legacyOrder, 'quests'],
          hidden: ['quests'],
        },
      }),
    ).not.toContain('quests');
  });

  it('turns the new overview widgets on for blank and unconfigured spaces', () => {
    const onByDefault = EXISTING_SPACE_OVERVIEW_OPT_IN_SECTIONS.filter(
      (key) => key !== 'core-contributors',
    );
    for (const key of onByDefault) {
      expect(visibleOverviewSections(undefined)).toContain(key);
      expect(visibleOverviewSections({})).toContain(key);
    }
    expect(visibleOverviewSections(undefined)).not.toContain(
      'core-contributors',
    );
    expect(visibleOverviewSections({})).not.toContain('core-contributors');
    expect(visibleOverviewSections(undefined)).not.toContain('around');
    expect(visibleOverviewSections(undefined)).not.toContain('needs');
  });

  it('does not turn Core contributors on for a blank or unconfigured space', () => {
    const created = visibleOverviewSections(defaultNewSpaceScreenLayout());
    expect(created).toEqual([...NEW_SPACE_OVERVIEW_VISIBLE_SECTIONS]);
    expect(visibleOverviewSections(undefined)).toEqual([
      ...DEFAULT_OVERVIEW_VISIBLE_SECTIONS,
    ]);
    expect(visibleOverviewSections(undefined)).not.toContain(
      'core-contributors',
    );
    expect(visibleOverviewSections({})).not.toContain('core-contributors');
    expect(visibleOverviewSections({ hidden: ['calendar'] })).not.toContain(
      'core-contributors',
    );
    expect(visibleOverviewRailSections(defaultNewSpaceScreenLayout())).toEqual(
      visibleOverviewRailSections(undefined),
    );
  });
});

describe('shouldShowOverviewPeopleTitle', () => {
  it('hides the title when people is the first visible widget', () => {
    expect(shouldShowOverviewPeopleTitle(['people', 'mission'])).toBe(false);
    expect(
      shouldShowOverviewPeopleTitle(DEFAULT_OVERVIEW_VISIBLE_SECTIONS),
    ).toBe(false);
  });

  it('shows the title when people is anywhere else', () => {
    expect(shouldShowOverviewPeopleTitle(['mission', 'people'])).toBe(true);
    expect(shouldShowOverviewPeopleTitle(['ask'])).toBe(true);
    expect(shouldShowOverviewPeopleTitle([])).toBe(true);
  });
});
