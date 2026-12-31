// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultNewSpaceScreenLayout } from '@hypha-platform/core/space/screen-layout';

/**
 * The dashboard itself, mounted with the layout of a space that never saved
 * one. The widgets are stand-ins that only say which section they are, so
 * this reads the order the page really puts on screen, at each width.
 */

const state = vi.hoisted(() => ({
  width: 1440,
  screenLayout: null as unknown,
}));

function marker(section: string) {
  return function OverviewWidgetStandIn({ placement }: { placement?: string }) {
    return (
      <div data-overview-section={section} data-placement={placement ?? ''} />
    );
  };
}

vi.mock('next/dynamic', () => ({ default: () => () => null }));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>,
}));

vi.mock('swr', () => ({
  default: () => ({ data: undefined, isLoading: false }),
}));

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useFormatter: () => ({ dateTime: () => '' }),
  useTranslations: () =>
    Object.assign((key: string) => key, { has: () => false }),
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ getAccessToken: async () => null }),
}));

vi.mock('@hypha-platform/core/client', () => ({
  useFindCoherences: () => ({ coherences: [], isLoading: false }),
  useMe: () => ({ person: null }),
  useSpaceBySlug: () => ({
    space: { title: 'Demo', screenLayout: state.screenLayout },
  }),
}));

vi.mock('@hypha-platform/epics', () => ({
  PersonAvatar: () => <span />,
  // Any section icon: a title is shown above People once it is not first.
  SPACE_SECTION_NAV_ICONS: new Proxy({}, { get: () => () => null }),
  getSignalPath: () => '',
  sortByMostRecentlyActive: <T,>(people: T[]) => people,
  useAiAskEnabled: () => true,
  useAiPanel: () => ({ open: false }),
  useChainScrollAtEdge: () => undefined,
  useMemberDirectoryConnect: () => ({ openChat: async () => {}, notice: null }),
  useMemberPresence: () => ({
    presenceById: new Map(),
    lastActiveById: new Map(),
  }),
  SignalCategoryTag: () => null,
  SpaceAttention: marker('needs'),
  SpaceOverviewLead: ({ part, variant }: { part: string; variant: string }) => (
    <div
      data-overview-section={part}
      data-placement={variant === 'rail' ? 'rail' : 'main'}
    />
  ),
  fillSpaceNounTemplate: (template: string) => template,
  useSpaceDocumentsWithStatuses: () => ({
    documents: { accepted: [], rejected: [], onVoting: [] },
    isLoading: false,
  }),
  useSpaceNoun: () => ({ kind: 'space' }),
}));

vi.mock('@hypha-platform/epics/boot-hold', () => ({
  useBootHold: () => undefined,
  useBootCovering: () => false,
}));

vi.mock('@hypha-platform/ui', () => ({
  Button: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipContent: () => null,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock('@web/components/ecosystem-diagram', () => ({
  EcosystemDiagram: () => null,
}));

vi.mock('@web/hooks/use-members', () => ({
  useMembers: () => ({
    persons: {
      data: [
        { id: 1, name: 'Ada', surname: 'Member' },
        { id: 2, name: 'Bo', surname: 'Member' },
      ],
      pagination: { total: 2 },
    },
    spaces: { data: [], pagination: { total: 0 } },
    isLoading: false,
  }),
}));

vi.mock('../export-token-holders-button', () => ({
  ExportTokenHoldersButton: () => null,
}));
vi.mock('../home-token-holdings-dashboard-lazy', () => ({
  HomeTokenHoldingsDashboardLazy: () => null,
}));
vi.mock('../signal-heat-map', () => ({ SignalHeatMaps: marker('quarter') }));
vi.mock('../space-activity', () => ({ SpaceActivityList: () => null }));
vi.mock('../overview-treasury-strip', () => ({
  OverviewTreasuryStrip: marker('treasury'),
}));
vi.mock('../overview-mission-widget', () => ({
  OverviewMissionWidget: marker('mission'),
}));
vi.mock('../overview-stats-widget', () => ({
  OverviewStatsWidget: marker('stats'),
}));
vi.mock('../overview-core-contributors-widget', () => ({
  OverviewCoreContributorsWidget: marker('core-contributors'),
}));
vi.mock('../overview-quests-widget', () => ({
  OverviewQuestsWidget: marker('quests'),
}));
vi.mock('../overview-top-signals-widget', () => ({
  OverviewTopSignalsWidget: marker('top-signals'),
}));
vi.mock('../overview-upcoming-calls-widget', () => ({
  OverviewUpcomingCallsWidget: marker('upcoming-calls'),
}));
vi.mock('../overview-liquid-treasury-widget', () => ({
  OverviewLiquidTreasuryWidget: marker('liquid-treasury'),
}));

import { SpaceDashboard } from '../space-dashboard';

/** Sections of one column, top to bottom. People is the dashboard's own strip. */
function sectionsIn(column: Element | null): string[] {
  if (!column) return [];
  return Array.from(
    column.querySelectorAll(
      '[data-overview-section], section[aria-label="peopleHere"]',
    ),
  ).map(
    (node) =>
      node.getAttribute('data-overview-section') ??
      (node.getAttribute('aria-label') === 'peopleHere' ? 'people' : ''),
  );
}

function mount(width: number) {
  state.width = width;
  const { container } = render(
    // The page passes the same "below xl" answer the dashboard works out.
    <SpaceDashboard spaceSlug="demo" mobileLayout={width <= 1279} />,
  );
  const surface = container.querySelector('.space-dashboard-surface');
  const rail = container.querySelector('[data-overview-rail]');
  return {
    main: sectionsIn(surface?.firstElementChild ?? null),
    rail: sectionsIn(rail),
    all: sectionsIn(surface),
    stats: container.querySelector('[data-overview-section="stats"]'),
    coreContributors: container.querySelector(
      '[data-overview-section="core-contributors"]',
    ),
  };
}

const DEFAULT_MAIN = [
  'people',
  'mission',
  'stats',
  'quests',
  'top-signals',
  'ask',
];
const NEW_SPACE_MAIN = [
  'people',
  'mission',
  'stats',
  'core-contributors',
  'quests',
  'top-signals',
  'ask',
];
const DEFAULT_RAIL = ['upcoming-calls', 'liquid-treasury'];
/** The original widgets, which a saved overview lists as hidden. */
const LEGACY_SECTIONS = [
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
];

beforeEach(() => {
  state.screenLayout = null;
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches:
          query === '(max-width: 1279px)'
            ? state.width <= 1279
            : query === '(min-width: 1024px)'
            ? state.width >= 1024
            : false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      } as unknown as MediaQueryList),
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SpaceDashboard default order', () => {
  it.each([
    ['desktop', 1440],
    ['tablet, below the desktop menu', 1100],
    ['phone', 390],
  ])(
    'keeps Core contributors off the blank-layout overview on %s',
    (_name, width) => {
      const shown = mount(width);

      expect(shown.main).toEqual(DEFAULT_MAIN);
      expect(shown.rail).toEqual(DEFAULT_RAIL);
      // Reading order of the whole page: the main column, then the side panel
      // (beside it on desktop, under it on a phone).
      expect(shown.all).toEqual([...DEFAULT_MAIN, ...DEFAULT_RAIL]);
      expect(shown.coreContributors).toBeNull();
      expect(shown.all).not.toContain('core-contributors');
    },
  );

  it.each([
    ['desktop', 1440],
    ['tablet, below the desktop menu', 1100],
    ['phone', 390],
  ])(
    'puts Core contributors after the stats cards on a newly created space on %s',
    (_name, width) => {
      state.screenLayout = defaultNewSpaceScreenLayout();
      const shown = mount(width);

      expect(shown.main).toEqual(NEW_SPACE_MAIN);
      expect(shown.rail).toEqual(DEFAULT_RAIL);
      expect(shown.all).toEqual([...NEW_SPACE_MAIN, ...DEFAULT_RAIL]);
      expect(shown.stats?.nextElementSibling).toBe(shown.coreContributors);
      expect(shown.coreContributors?.getAttribute('data-placement')).toBe(
        'main',
      );
    },
  );

  it('puts Core contributors after the stats cards when the space opts in', () => {
    state.screenLayout = {
      overview: {
        order: [
          'people',
          'mission',
          'stats',
          'core-contributors',
          'quests',
          'top-signals',
          'ask',
        ],
        hidden: LEGACY_SECTIONS,
      },
    };
    const shown = mount(1440);
    expect(shown.main).toEqual([
      'people',
      'mission',
      'stats',
      'core-contributors',
      'quests',
      'top-signals',
    ]);
    expect(shown.stats?.nextElementSibling).toBe(shown.coreContributors);
    expect(shown.coreContributors?.getAttribute('data-placement')).toBe('main');
  });

  it('keeps the same order for a space with saved screens but no saved overview', () => {
    state.screenLayout = { hidden: ['calendar'] };
    expect(mount(1440).main).toEqual(DEFAULT_MAIN);
    cleanup();
    expect(mount(390).main).toEqual(DEFAULT_MAIN);
  });

  it('leaves a saved overview alone: the widget stays off until the space lists it', () => {
    state.screenLayout = {
      overview: {
        order: ['people', 'mission', 'stats', 'quests'],
        hidden: LEGACY_SECTIONS,
      },
    };
    const saved = mount(1440);
    expect(saved.all).not.toContain('core-contributors');
    expect(saved.main.slice(0, 4)).toEqual([
      'people',
      'mission',
      'stats',
      'quests',
    ]);
    cleanup();

    // Opted in at a slot of its own choosing: the saved slot is kept.
    state.screenLayout = {
      overview: {
        order: ['core-contributors', 'people', 'mission', 'stats'],
        hidden: LEGACY_SECTIONS,
      },
    };
    expect(mount(390).main[0]).toBe('core-contributors');
  });
});
