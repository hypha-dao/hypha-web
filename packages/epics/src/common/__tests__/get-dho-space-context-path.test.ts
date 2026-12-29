import { describe, expect, it } from 'vitest';
import { getDhoSpaceContextPath } from '../get-dho-space-context-path';

describe('getDhoSpaceContextPath', () => {
  it('preserves the active tab when switching spaces', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/coherence/new-signal',
        lang: 'en',
        spaceSlug: 'next-space',
      }),
    ).toBe('/en/dho/next-space/coherence');
  });

  it('preserves supported tabs beyond agreements', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/members',
        lang: 'en',
        spaceSlug: 'next-space',
      }),
    ).toBe('/en/dho/next-space/members');
  });

  it('preserves treasury when switching spaces from treasury create overlay', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/treasury/create/issue-new-token',
        lang: 'en',
        spaceSlug: 'next-space',
      }),
    ).toBe('/en/dho/next-space/treasury');
  });

  it('preserves calendar when switching spaces from the calendar tab', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/calendar',
        lang: 'en',
        spaceSlug: 'next-space',
      }),
    ).toBe('/en/dho/next-space/calendar');
  });

  it('keeps Compass when switching spaces from the old or new path', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/context',
        lang: 'en',
        spaceSlug: 'next-space',
      }),
    ).toBe('/en/dho/next-space/compass');
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/purpose/create',
        lang: 'en',
        spaceSlug: 'next-space',
      }),
    ).toBe('/en/dho/next-space/compass');
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/compass/create',
        lang: 'en',
        spaceSlug: 'next-space',
      }),
    ).toBe('/en/dho/next-space/compass');
  });

  it('preserves calendar when switching spaces from the calendar create overlay', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/calendar/new-scheduled-item',
        lang: 'en',
        spaceSlug: 'next-space',
      }),
    ).toBe('/en/dho/next-space/calendar');
  });

  it('falls back to agreements for non-tab overlay routes', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/space/create',
        lang: 'en',
        spaceSlug: 'next-space',
      }),
    ).toBe('/en/dho/next-space/agreements');
  });

  it('preserves null and undefined pathnames', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: null,
        lang: 'en',
        spaceSlug: 'next-space',
      }),
    ).toBeNull();
    expect(
      getDhoSpaceContextPath({
        pathname: undefined,
        lang: 'en',
        spaceSlug: 'next-space',
      }),
    ).toBeUndefined();
  });

  it('opens the space when the current page is not a space', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/my-spaces',
        lang: 'en',
        spaceSlug: 'next-space',
      }),
    ).toBe('/en/dho/next-space/overview');
  });

  it('opens the first screen when overview is hidden', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/my-spaces',
        lang: 'en',
        spaceSlug: 'next-space',
        space: {
          screenLayout: {
            order: ['treasury', 'overview', 'agreements'],
            hidden: ['overview'],
          },
        },
      }),
    ).toBe('/en/dho/next-space/treasury');
  });

  it('keeps every space screen, including quests, energy, and pipeline', () => {
    for (const screen of [
      'overview',
      'energy',
      'compass',
      'coherence',
      'calendar',
      'quests',
      'pipeline',
      'task-board',
      'agreements',
      'treasury',
      'wallet',
      'members',
      'messages',
      'memory',
    ]) {
      expect(
        getDhoSpaceContextPath({
          pathname: `/en/dho/current-space/${screen}/detail`,
          lang: 'en',
          spaceSlug: 'next-space',
        }),
      ).toBe(`/en/dho/next-space/${screen}`);
    }
  });

  it('maps legacy /north-star paths to /compass when switching spaces', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/north-star/create',
        lang: 'en',
        spaceSlug: 'next-space',
      }),
    ).toBe('/en/dho/next-space/compass');
  });

  it('stays on quests when the next space shows quests', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/quests/quest/some-quest',
        lang: 'en',
        spaceSlug: 'next-space',
        space: {
          screenLayout: { hidden: ['calendar'] },
          pipelineEnabled: true,
        },
      }),
    ).toBe('/en/dho/next-space/quests');
  });

  it('opens the first screen when the next space hides this one', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/quests',
        lang: 'en',
        spaceSlug: 'next-space',
        space: {
          screenLayout: {
            order: ['treasury', 'overview', 'quests'],
            hidden: ['quests'],
          },
        },
      }),
    ).toBe('/en/dho/next-space/treasury');
  });

  it('opens the first screen when pipeline or energy is off', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/pipeline/track/one',
        lang: 'en',
        spaceSlug: 'next-space',
        space: { pipelineEnabled: false, energyEnabled: false },
      }),
    ).toBe('/en/dho/next-space/overview');
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/energy',
        lang: 'en',
        spaceSlug: 'next-space',
        space: { pipelineEnabled: false, energyEnabled: false },
      }),
    ).toBe('/en/dho/next-space/overview');
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/energy',
        lang: 'en',
        spaceSlug: 'next-space',
        space: { energyEnabled: true, pipelineEnabled: false },
      }),
    ).toBe('/en/dho/next-space/energy');
  });

  it('keeps the task board only when the next space turned it on', () => {
    const pathname = '/en/dho/current-space/task-board';
    expect(
      getDhoSpaceContextPath({
        pathname,
        lang: 'en',
        spaceSlug: 'next-space',
        space: { taskBoardEnabled: true },
      }),
    ).toBe('/en/dho/next-space/task-board');
    expect(
      getDhoSpaceContextPath({
        pathname,
        lang: 'en',
        spaceSlug: 'next-space',
        space: { taskBoardEnabled: false },
      }),
    ).toBe('/en/dho/next-space/overview');
  });

  it('keeps banking with treasury, and leaves it when treasury is hidden', () => {
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/banking',
        lang: 'en',
        spaceSlug: 'next-space',
        space: { screenLayout: { hidden: [] } },
      }),
    ).toBe('/en/dho/next-space/banking');
    expect(
      getDhoSpaceContextPath({
        pathname: '/en/dho/current-space/banking',
        lang: 'en',
        spaceSlug: 'next-space',
        space: { screenLayout: { hidden: ['treasury'] } },
      }),
    ).toBe('/en/dho/next-space/overview');
  });
});
