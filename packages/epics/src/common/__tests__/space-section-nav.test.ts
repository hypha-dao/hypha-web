import { describe, expect, it } from 'vitest';
import {
  SPACE_SECTION_NAV_GROUP,
  buildSpaceSectionNavItems,
  namedSpaceScreen,
  partitionSpaceSectionNavForTabs,
  spaceMenuLabel,
  type SpaceSectionNavKey,
} from '../space-section-nav';

const base = {
  lang: 'en',
  spaceSlug: 'hypha',
  pathname: '/en/dho/hypha/overview',
};

/** Visibility-sheet default web menu for blank / existing spaces. */
const menuKeys = [
  'overview',
  'context',
  'coherence',
  'quests',
  'agreements',
  'treasury',
  'members',
] as const;

describe('buildSpaceSectionNavItems', () => {
  it('keeps the menu to the screens a space shows by default', () => {
    const items = buildSpaceSectionNavItems(base);
    expect(items.map((item) => item.key)).toEqual([...menuKeys]);
    expect(
      items.every((item) => item.group === SPACE_SECTION_NAV_GROUP[item.key]),
    ).toBe(true);
    expect(SPACE_SECTION_NAV_GROUP.memory).toBe('primary');
    expect(items.find((item) => item.key === 'overview')?.active).toBe(true);
    expect(items.find((item) => item.key === 'context')?.href).toBe(
      '/en/dho/hypha/compass',
    );
    expect(items.filter((item) => item.active)).toHaveLength(1);
  });

  it('adds space memory when that section is on', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      memoryEnabled: true,
    });
    expect(items.map((item) => item.key)).toEqual([
      'overview',
      'context',
      'coherence',
      'quests',
      'agreements',
      'treasury',
      'members',
      'memory',
    ]);
  });

  it('omits signals when coherence is off', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      coherenceEnabled: false,
    });
    expect(items.map((item) => item.key)).not.toContain('coherence');
  });

  it('places pipeline after treasury when that screen is on', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pipelineEnabled: true,
      memoryEnabled: true,
    });
    expect(items.map((item) => item.key)).toEqual([
      'overview',
      'context',
      'coherence',
      'quests',
      'agreements',
      'treasury',
      'pipeline',
      'members',
      'memory',
    ]);
  });

  it('keeps the space dashboard first and energy directly under it', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pipelineEnabled: true,
      energyEnabled: true,
      memoryEnabled: true,
    });
    expect(items.map((item) => item.key)).toEqual([
      'overview',
      'energy',
      'context',
      'coherence',
      'quests',
      'agreements',
      'treasury',
      'pipeline',
      'members',
      'memory',
    ]);
    expect(items.find((item) => item.key === 'energy')?.href).toBe(
      '/en/dho/hypha/energy',
    );
    expect(items.find((item) => item.key === 'overview')?.href).toBe(
      '/en/dho/hypha/overview?board=space',
    );
    expect(SPACE_SECTION_NAV_GROUP.energy).toBe('primary');
    expect(items.find((item) => item.active)?.key).toBe('overview');
  });

  it('keeps wallet, messages, ecosystem, and calendar off until a space opts in', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pipelineEnabled: true,
      energyEnabled: true,
      memoryEnabled: true,
    });
    const keys = items.map((item) => item.key);
    expect(keys.indexOf('quests')).toBe(keys.indexOf('coherence') + 1);
    expect(keys).toContain('members');
    expect(keys).not.toContain('calendar');
    expect(keys).not.toContain('wallet');
    expect(keys).not.toContain('messages');
    expect(keys).not.toContain('ecosystem-navigation');
    expect(keys).not.toContain('rewards');
  });

  it('shows ecosystem when a space saved it in screen order', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      screenLayout: {
        order: [
          'overview',
          'context',
          'ecosystem-navigation',
          'coherence',
          'quests',
          'agreements',
          'treasury',
          'members',
          'calendar',
        ],
        hidden: [],
      },
    });
    const keys = items.map((item) => item.key);
    expect(keys.indexOf('ecosystem-navigation')).toBe(
      keys.indexOf('context') + 1,
    );
  });

  it('marks the matching menu pathname active', () => {
    const keys: SpaceSectionNavKey[] = [
      'overview',
      'agreements',
      'coherence',
      'members',
      'treasury',
      'memory',
      'context',
    ];
    for (const key of keys) {
      const items = buildSpaceSectionNavItems({
        ...base,
        pathname: `/en/dho/hypha/${key}/extra`,
        memoryEnabled: true,
      });
      const active = items.filter((item) => item.active);
      expect(active).toHaveLength(1);
      expect(active[0]?.key).toBe(key);
    }
  });

  it('selects energy on the energy screen when that section is on', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pathname: '/en/dho/hypha/energy',
      energyEnabled: true,
    });
    expect(items.find((item) => item.active)?.key).toBe('energy');
  });

  it('omits energy when the space is not an energy community', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pathname: '/en/dho/hypha/energy',
    });
    expect(items.map((item) => item.key)).not.toContain('energy');
    expect(items.find((item) => item.active)).toBeUndefined();
  });

  it('keeps Home selected on rewards, which still live on the dashboard', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pathname: '/en/dho/hypha/rewards',
      pipelineEnabled: true,
      energyEnabled: true,
    });
    expect(items.find((item) => item.active)?.key).toBe('overview');
  });

  it('selects ecosystem on the ecosystem navigation screen', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pathname: '/en/dho/hypha/ecosystem-navigation',
      screenLayout: {
        order: [
          'overview',
          'context',
          'ecosystem-navigation',
          'coherence',
          'quests',
          'agreements',
          'treasury',
          'members',
          'calendar',
        ],
        hidden: [],
      },
    });
    expect(
      items.find((item) => item.key === 'ecosystem-navigation')?.active,
    ).toBe(true);
    expect(
      items.find((item) => item.key === 'ecosystem-navigation')?.href,
    ).toBe('/en/dho/hypha/ecosystem-navigation');
  });

  it('selects deals on the deal screen', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pathname: '/en/dho/hypha/pipeline',
      pipelineEnabled: true,
    });
    expect(items.find((item) => item.active)?.key).toBe('pipeline');
  });

  it('treats /compass and legacy /purpose as the context screen', () => {
    for (const pathname of ['/en/dho/hypha/compass', '/en/dho/hypha/purpose']) {
      const items = buildSpaceSectionNavItems({
        ...base,
        pathname,
      });
      expect(items.find((item) => item.key === 'context')?.active).toBe(true);
      expect(items.filter((item) => item.active)).toHaveLength(1);
    }
  });

  it('treats /banking as treasury for active state', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pathname: '/en/dho/hypha/banking',
    });
    expect(items.map((item) => item.key)).not.toContain('banking');
    expect(items.find((item) => item.key === 'treasury')?.active).toBe(true);
    expect(items.filter((item) => item.active)).toHaveLength(1);
  });

  it('uses a saved order and hides screens for this space', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pipelineEnabled: true,
      energyEnabled: true,
      memoryEnabled: true,
      screenLayout: {
        order: [
          'members',
          'overview',
          'quests',
          'pipeline',
          'context',
          'coherence',
          'agreements',
          'treasury',
          'energy',
          'memory',
        ],
        hidden: ['agreements', 'overview'],
      },
    });
    expect(items.map((item) => item.key)).toEqual([
      'members',
      'quests',
      'pipeline',
      'context',
      'coherence',
      'treasury',
      'energy',
      'memory',
    ]);
  });

  it('places the task board after pipeline when that screen is on', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pathname: '/en/dho/hypha/task-board',
      pipelineEnabled: true,
      taskBoardEnabled: true,
    });
    const keys = items.map((item) => item.key);
    expect(keys.indexOf('task-board')).toBe(keys.indexOf('pipeline') + 1);
    expect(items.find((item) => item.key === 'task-board')).toMatchObject({
      href: '/en/dho/hypha/task-board',
      active: true,
    });
  });

  it('keeps the task board out of the menu until it is activated', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pipelineEnabled: true,
      taskBoardEnabled: false,
      screenLayout: { order: ['overview', 'task-board'], hidden: [] },
    });
    expect(items.map((item) => item.key)).toContain('pipeline');
    expect(items.map((item) => item.key)).not.toContain('task-board');
  });

  it('keeps pipeline out of the menu until it is activated', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pipelineEnabled: false,
      screenLayout: {
        order: ['overview', 'pipeline', 'quests'],
        hidden: [],
      },
    });
    expect(items.map((item) => item.key)).not.toContain('pipeline');
    expect(items.map((item) => item.key).indexOf('quests')).toBeGreaterThan(
      items.map((item) => item.key).indexOf('overview'),
    );
  });

  it('omits hiddenMobile screens only for the mobile bottom nav', () => {
    const layout = {
      order: [
        'overview',
        'context',
        'coherence',
        'quests',
        'agreements',
        'treasury',
        'members',
        'calendar',
      ],
      hidden: [],
      hiddenMobile: ['calendar', 'agreements'],
    };
    const desktop = buildSpaceSectionNavItems({
      ...base,
      screenLayout: layout,
    });
    expect(desktop.map((item) => item.key)).toEqual(
      expect.arrayContaining(['calendar', 'agreements']),
    );
    const mobile = buildSpaceSectionNavItems({
      ...base,
      screenLayout: layout,
      forMobile: true,
    });
    expect(mobile.map((item) => item.key)).not.toContain('calendar');
    expect(mobile.map((item) => item.key)).not.toContain('agreements');
    expect(mobile.map((item) => item.key)).toContain('overview');
  });
});

describe('partitionSpaceSectionNavForTabs', () => {
  it('puts the menu in the primary strip', () => {
    const { primary, more } = partitionSpaceSectionNavForTabs(
      buildSpaceSectionNavItems({ ...base, memoryEnabled: true }),
    );
    expect(primary.map((item) => item.key)).toEqual([
      'overview',
      'context',
      'coherence',
      'quests',
      'agreements',
      'treasury',
      'members',
      'memory',
    ]);
    expect(more).toEqual([]);
  });

  it('keeps the same primary tabs on a dashboard screen', () => {
    const calendarLayout = {
      order: [
        'overview',
        'context',
        'coherence',
        'quests',
        'agreements',
        'treasury',
        'members',
        'calendar',
      ],
      hidden: [] as string[],
    };
    const onCalendar = partitionSpaceSectionNavForTabs(
      buildSpaceSectionNavItems({
        ...base,
        pathname: '/en/dho/hypha/calendar',
        screenLayout: calendarLayout,
      }),
    );
    const onOverview = partitionSpaceSectionNavForTabs(
      buildSpaceSectionNavItems({
        ...base,
        screenLayout: calendarLayout,
      }),
    );
    expect(onCalendar.primary.map((item) => item.key)).toEqual(
      onOverview.primary.map((item) => item.key),
    );
    expect(onCalendar.primary.find((item) => item.active)?.key).toBe(
      'calendar',
    );
    expect(onOverview.primary.find((item) => item.active)?.key).toBe(
      'overview',
    );
  });
});

describe('namedSpaceScreen', () => {
  it('uses the saved name for this language', () => {
    expect(
      namedSpaceScreen(
        'context',
        'Kompas',
        { labels: { context: { nl: 'Kompass' } } },
        'nl',
      ),
    ).toBe('Kompass');
  });

  it('keeps the translated default when the space has no custom name', () => {
    expect(namedSpaceScreen('context', 'Kompas', { labels: {} }, 'nl')).toBe(
      'Kompas',
    );
    expect(namedSpaceScreen('context', 'Kompas', null, 'nl')).toBe('Kompas');
  });
});

const menuText = {
  overview: 'Overzicht',
  agreements: 'Overeenkomsten',
  quests: 'Quests',
  members: 'Leden',
  treasury: 'Schatkist',
  wallet: 'Portemonnee',
  messages: 'Chat',
  calendar: 'Kalender',
  signals: 'Signalen',
  pipeline: 'Pipeline',
  taskBoard: 'Takenbord',
  energy: 'Energie',
  rewards: 'Beloningen',
  memory: 'Geheugen',
  context: 'Kompas',
  ecosystem: 'Ecosysteem',
};

describe('spaceMenuLabel', () => {
  it('uses the same saved name the left menu shows', () => {
    expect(
      spaceMenuLabel(
        'context',
        menuText,
        { labels: { context: { nl: 'Kompass' } } },
        'nl',
      ),
    ).toBe('Kompass');
  });

  it('uses the left menu default when the space has no custom name', () => {
    expect(spaceMenuLabel('context', menuText, null, 'nl')).toBe('Kompas');
  });
});
