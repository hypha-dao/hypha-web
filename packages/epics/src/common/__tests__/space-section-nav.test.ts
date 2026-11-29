import { describe, expect, it } from 'vitest';
import {
  SPACE_SECTION_NAV_GROUP,
  buildSpaceSectionNavItems,
  partitionSpaceSectionNavForTabs,
  type SpaceSectionNavKey,
} from '../space-section-nav';

const base = {
  lang: 'en',
  spaceSlug: 'hypha',
  pathname: '/en/dho/hypha/overview',
};

const menuKeys = [
  'overview',
  'context',
  'coherence',
  'quests',
  'agreements',
  'treasury',
  'wallet',
  'members',
  'calendar',
  'messages',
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
      '/en/dho/hypha/north-star',
    );
    expect(items.filter((item) => item.active)).toHaveLength(1);
  });

  it('adds space memory when that section is on', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      memoryEnabled: true,
    });
    expect(items.map((item) => item.key)).toEqual([...menuKeys, 'memory']);
  });

  it('omits signals when coherence is off', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      coherenceEnabled: false,
    });
    expect(items.map((item) => item.key)).not.toContain('coherence');
  });

  it('places pipeline after quests when that screen is on', () => {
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
      'pipeline',
      'agreements',
      'treasury',
      'wallet',
      'members',
      'calendar',
      'messages',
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
      'pipeline',
      'agreements',
      'treasury',
      'wallet',
      'members',
      'calendar',
      'messages',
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

  it('keeps rewards and ecosystem off the menu', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pipelineEnabled: true,
      energyEnabled: true,
      memoryEnabled: true,
    });
    const keys = items.map((item) => item.key);
    expect(keys.indexOf('calendar')).toBe(keys.indexOf('members') + 1);
    expect(keys).toContain('members');
    expect(keys).not.toContain('rewards');
    expect(keys).not.toContain('ecosystem-navigation');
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

  it('keeps Home selected on screens that now live on the dashboard', () => {
    for (const key of ['rewards', 'ecosystem-navigation']) {
      const items = buildSpaceSectionNavItems({
        ...base,
        pathname: `/en/dho/hypha/${key}`,
        pipelineEnabled: true,
        energyEnabled: true,
      });
      expect(items.find((item) => item.active)?.key).toBe('overview');
    }
  });

  it('selects deals on the deal screen', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pathname: '/en/dho/hypha/pipeline',
      pipelineEnabled: true,
    });
    expect(items.find((item) => item.active)?.key).toBe('pipeline');
  });

  it('treats /north-star as the context screen', () => {
    const items = buildSpaceSectionNavItems({
      ...base,
      pathname: '/en/dho/hypha/north-star',
    });
    expect(items.find((item) => item.key === 'context')?.active).toBe(true);
    expect(items.filter((item) => item.active)).toHaveLength(1);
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
      'wallet',
      'calendar',
      'messages',
      'memory',
    ]);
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
});

describe('partitionSpaceSectionNavForTabs', () => {
  it('puts the menu in the primary strip', () => {
    const { primary, more } = partitionSpaceSectionNavForTabs(
      buildSpaceSectionNavItems({ ...base, memoryEnabled: true }),
    );
    expect(primary.map((item) => item.key)).toEqual([...menuKeys, 'memory']);
    expect(more).toEqual([]);
  });

  it('keeps the same primary tabs on a dashboard screen', () => {
    const onCalendar = partitionSpaceSectionNavForTabs(
      buildSpaceSectionNavItems({
        ...base,
        pathname: '/en/dho/hypha/calendar',
      }),
    );
    const onOverview = partitionSpaceSectionNavForTabs(
      buildSpaceSectionNavItems(base),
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
