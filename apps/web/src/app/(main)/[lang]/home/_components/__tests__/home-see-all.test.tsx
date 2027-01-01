// @vitest-environment jsdom
import * as React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MEMBER_HOME_ADVENTURE_FEED_LIMIT,
  type MemberHomeFeed,
} from '@hypha-platform/core/member-home-feed';

import {
  FIXED_NOW,
  MockLink,
  homeAdventureDirectory,
  homeCall,
  homeFeed,
  homeMilestone,
  homeProposal,
  homeQuest,
  homeSignal,
  homeSignals,
  homeSpace,
  homeTask,
  resetHomeAdventureDirectory,
  resetHomeSignals,
  translate,
} from './home-test-utils';

const gate = vi.hoisted(() => ({
  feed: null as MemberHomeFeed | null,
  refreshed: 0,
}));

vi.mock('next-intl', () => ({
  useTranslations: () =>
    Object.assign(
      (key: string, values?: Record<string, unknown>) => translate(key, values),
      { has: () => true },
    ),
  useNow: () => FIXED_NOW,
  useLocale: () => 'en',
  useFormatter: () => ({
    relativeTime: () => '12m ago',
    dateTime: () => '5:30 PM',
    dateTimeRange: () => '4:00–5:00 PM',
    number: (value: number) => String(value),
  }),
}));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock(
  '@hypha-platform/epics',
  async () => (await import('./home-test-utils')).homeEpicsStubs,
);
vi.mock('@hypha-platform/core/client', () => ({
  DOCUMENT_LABEL_BADGE_KEYS: {},
  normalizeProposalDocumentLabel: (label?: string) => label ?? null,
  canonicalSignalType: (type?: string | null) =>
    (type ?? '').trim().toLowerCase(),
  COHERENCE_TYPE_OPTIONS: [
    { type: 'opportunity', title: 'Opportunity' },
    { type: 'tension', title: 'Tension' },
  ],
  spaceQuestDetailHref: (
    lang: string,
    space: string,
    quest: string,
    ...rest: string[]
  ) => [`/${lang}/dho/${space}/quests/quest/${quest}`, ...rest].join('/'),
}));

vi.mock(
  '@hypha-platform/ui',
  async () => (await import('./home-test-utils')).homeUiStubs,
);
vi.mock('../home-shell', () => ({
  useHomeGate: () => ({
    phase: 'ready',
    feed: gate.feed,
    retry: () => undefined,
    refreshFeed: () => {
      gate.refreshed += 1;
    },
    markVoted: () => undefined,
    greetingName: 'Vlad',
  }),
  useHomeGreetingKey: () => 'greetingAfternoon',
  HomeShell: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  HomeGateFallback: () => null,
}));
vi.mock('../home-signals', async (importOriginal) => ({
  // The real sort switch, and a plain list in place of the cards.
  HomeSignalSortTabs: (await importOriginal<typeof import('../home-signals')>())
    .HomeSignalSortTabs,
  HomeSignalList: ({
    signals,
    total,
    resetKey,
    onLoadMore,
    loadingMore,
    onVoted,
  }: {
    signals: Array<{ title: string }>;
    total: number;
    resetKey: string;
    onLoadMore: () => void;
    loadingMore: boolean;
    onVoted: () => Promise<unknown>;
  }) => (
    <div
      data-testid="signal-list"
      data-total={total}
      data-reset-key={resetKey}
      data-loading-more={String(loadingMore)}
    >
      <ul>
        {signals.map((signal) => (
          <li key={signal.title}>{signal.title}</li>
        ))}
      </ul>
      <button type="button" onClick={onLoadMore}>
        more
      </button>
      <button type="button" onClick={() => void onVoted()}>
        voted
      </button>
    </div>
  ),
}));
vi.mock(
  '../use-home-signals',
  async () => (await import('./home-test-utils')).homeUseSignalsStubs,
);
vi.mock(
  '../use-home-adventures',
  async () => (await import('./home-test-utils')).homeUseAdventuresStubs,
);
vi.mock('../home-proposal-modal', () => ({ HomeProposalModal: () => null }));

import {
  HomeAdventuresAll,
  HomeCallsAll,
  HomeProposalsAll,
  HomeSignalsAll,
} from '../home-see-all';

const ROADMAP = 'Publish the Q4 platform roadmap';
const REWARDS = 'Open a seasonal contributor rewards window';

const spaces = [
  homeSpace(),
  homeSpace({ id: 502, slug: 'hypha-tokenomics', title: 'Hypha Tokenomics' }),
  homeSpace({ id: 503, slug: 'zeta-lab', title: 'Zeta Lab' }),
];

function pickerOptions() {
  const picker = screen.getByRole('combobox', { name: 'space-picker' });
  return Array.from((picker as HTMLSelectElement).options).map(
    (option) => option.textContent,
  );
}

function search(placeholder: string, text: string) {
  fireEvent.change(screen.getByRole('textbox', { name: placeholder }), {
    target: { value: text },
  });
}

function pickSpace(slug: string) {
  fireEvent.change(screen.getByRole('combobox', { name: 'space-picker' }), {
    target: { value: slug },
  });
}

describe('SEE ALL search and space filter', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    gate.refreshed = 0;
    resetHomeAdventureDirectory();
    gate.feed = homeFeed({
      spaces,
      proposals: [
        homeProposal(),
        homeProposal({
          id: 702,
          slug: 'roadmap',
          title: ROADMAP,
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
        }),
      ],
    });
  });
  afterEach(cleanup);

  it('lists All spaces and every member space with its count on 04a', () => {
    render(<HomeProposalsAll lang="en" />);
    expect(screen.getByTestId('home-see-all-toolbar')).toBeTruthy();
    expect(pickerOptions()).toEqual([
      'allSpaces 2',
      'Hypha Platform 1',
      'Hypha Tokenomics 1',
      'Zeta Lab 0',
    ]);
  });

  it('narrows 04a by proposal title or space name, and recounts spaces', () => {
    render(<HomeProposalsAll lang="en" />);
    search('searchProposals', 'roadmap');
    expect(screen.getByText(ROADMAP)).toBeTruthy();
    expect(screen.queryByText(REWARDS)).toBeNull();
    expect(pickerOptions()).toEqual([
      'allSpaces 1',
      'Hypha Platform 1',
      'Hypha Tokenomics 0',
      'Zeta Lab 0',
    ]);

    search('searchProposals', 'tokenomics');
    expect(screen.getByText(REWARDS)).toBeTruthy();
    expect(screen.queryByText(ROADMAP)).toBeNull();
  });

  it('narrows 04a to the chosen space and says when nothing matches', () => {
    render(<HomeProposalsAll lang="en" />);
    pickSpace('hypha-tokenomics');
    expect(screen.getByText(REWARDS)).toBeTruthy();
    expect(screen.queryByText(ROADMAP)).toBeNull();

    pickSpace('zeta-lab');
    expect(screen.getByText('listEmptyFiltered')).toBeTruthy();

    pickSpace('__all-spaces__');
    expect(screen.getByText(REWARDS)).toBeTruthy();
    expect(screen.getByText(ROADMAP)).toBeTruthy();
  });

  it('offers all of 85 member spaces', () => {
    gate.feed = homeFeed({
      spaces: Array.from({ length: 85 }, (_, index) =>
        homeSpace({
          id: 1000 + index,
          slug: `space-${index}`,
          title: `Space ${String(index).padStart(2, '0')}`,
        }),
      ),
      proposals: [],
    });
    render(<HomeProposalsAll lang="en" />);
    expect(pickerOptions()).toHaveLength(86);
  });

  it('applies the same filter to 04b calls', () => {
    gate.feed = homeFeed({
      spaces,
      calls: [
        homeCall(),
        homeCall({
          id: '902',
          itemId: 902,
          title: 'Token Working Group',
          spaceSlug: 'hypha-tokenomics',
          spaceTitle: 'Hypha Tokenomics',
        }),
      ],
    });
    render(<HomeCallsAll lang="en" />);
    expect(pickerOptions()[0]).toBe('allSpaces 2');
    search('searchCalls', 'token');
    expect(screen.getByText('Token Working Group')).toBeTruthy();
    expect(screen.queryByText('Build Council')).toBeNull();
  });

  describe('04c Latest signals', () => {
    const listed = () =>
      screen.getAllByRole('listitem').map((item) => item.textContent);
    const heading = () => screen.getByRole('heading', { level: 1 }).textContent;
    const tabs = (testId: string) =>
      within(screen.getByTestId(testId))
        .getAllByRole('tab')
        .map((entry) => entry.textContent);
    const chosen = (testId: string) =>
      screen
        .getByTestId(testId)
        .closest('[data-value]')
        ?.getAttribute('data-value');
    /** What the page last asked the server for. */
    const asked = () => homeSignals.asked.at(-1);
    /** Lets the search finish waiting for the next keystroke. */
    const settle = () => act(() => void vi.advanceTimersByTime(300));

    /** What the server counts for 258 signals in two of the three spaces. */
    const facets = {
      spaces: [
        { slug: 'hypha-platform', count: 200 },
        { slug: 'zeta-lab', count: 58 },
      ],
      time: { all: 258, week: 15, month: 100 },
      types: [
        { type: 'opportunity', count: 200 },
        { type: 'tension', count: 58 },
      ],
    };

    beforeEach(() => {
      vi.useFakeTimers();
      gate.feed = homeFeed({ spaces });
      resetHomeSignals({
        signals: [
          homeSignal({ id: 341, title: 'Raised today' }),
          homeSignal({ id: 342, slug: 'second', title: 'Raised yesterday' }),
        ],
        total: 258,
        facets,
      });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('is titled Latest signals with no count, and no line about a first hundred', () => {
      render(<HomeSignalsAll lang="en" />);
      // 258 signals match: the title still carries no "(258)".
      expect(heading()).toBe('signalsPageTitle');
      expect(screen.getByText('signalsPageSubtitle')).toBeTruthy();
      expect(document.body.textContent).not.toContain('signalsTruncated');
    });

    it('asks the server for latest activity first, every space, time and type', () => {
      render(<HomeSignalsAll lang="en" />);
      expect(tabs('home-signals-sort')).toEqual([
        'signalsSortActivity',
        'signalsSortNewest',
      ]);
      expect(chosen('home-signals-sort')).toBe('activity');
      expect(asked()).toEqual({
        sort: 'activity',
        spaces: [],
        time: 'all',
        type: '',
        query: '',
      });
      // The list is shown in the order the server gave it.
      expect(listed()).toEqual(['Raised today', 'Raised yesterday']);
    });

    it('asks for the newest raised on the switch, and remembers the choice', () => {
      const first = render(<HomeSignalsAll lang="en" />);
      fireEvent.click(screen.getByTestId('home-signals-sort-newest'));
      expect(chosen('home-signals-sort')).toBe('newest');
      expect(asked()?.sort).toBe('newest');
      expect(window.sessionStorage.getItem('hypha.home.signal-sort')).toBe(
        'newest',
      );

      // The page opened again in the same tab starts on the chosen order.
      first.unmount();
      homeSignals.asked = [];
      render(<HomeSignalsAll lang="en" />);
      expect(chosen('home-signals-sort')).toBe('newest');
      expect(asked()?.sort).toBe('newest');
      fireEvent.click(screen.getByTestId('home-signals-sort-activity'));
      expect(asked()?.sort).toBe('activity');
    });

    it('asks for the chosen space', () => {
      render(<HomeSignalsAll lang="en" />);
      pickSpace('zeta-lab');
      expect(asked()?.spaces).toEqual(['zeta-lab']);
      pickSpace('__all-spaces__');
      expect(asked()?.spaces).toEqual([]);
    });

    it('asks for the search once the typing stops, not on every key', () => {
      render(<HomeSignalsAll lang="en" />);
      const before = homeSignals.asked.length;
      search('searchSignals', 'o');
      search('searchSignals', 'of');
      search('searchSignals', '  office ');
      // The box shows what was typed; the server is not asked yet.
      expect(
        (
          screen.getByRole('textbox', {
            name: 'searchSignals',
          }) as HTMLInputElement
        ).value,
      ).toBe('  office ');
      expect(
        homeSignals.asked.slice(before).every((query) => query.query === ''),
      ).toBe(true);
      settle();
      expect(asked()?.query).toBe('office');
      expect(
        homeSignals.asked.some(
          (query) => query.query === 'o' || query.query === 'of',
        ),
      ).toBe(false);
    });

    it('keeps the search and the filters when the order changes', () => {
      render(<HomeSignalsAll lang="en" />);
      search('searchSignals', 'old');
      settle();
      pickSpace('zeta-lab');
      fireEvent.click(screen.getByTestId('home-signals-time-month'));
      fireEvent.click(screen.getByTestId('home-signals-type-tension'));
      fireEvent.click(screen.getByTestId('home-signals-sort-newest'));
      expect(asked()).toEqual({
        sort: 'newest',
        spaces: ['zeta-lab'],
        time: 'month',
        type: 'tension',
        query: 'old',
      });
    });

    it('counts every matching signal on the filters, not the ones read so far', () => {
      render(<HomeSignalsAll lang="en" />);
      // Two signals were read; the server counted 258.
      expect(listed()).toHaveLength(2);
      expect(pickerOptions()).toEqual([
        'allSpaces 258',
        'Hypha Platform 200',
        'Zeta Lab 58',
        // A space with no signal comes after the ones that have some.
        'Hypha Tokenomics 0',
      ]);
      expect(tabs('home-signals-time')).toEqual([
        'signalsTimeAll(258)',
        'signalsTimeWeek(15)',
        'signalsTimeMonth(100)',
      ]);
      expect(tabs('home-signals-type')).toEqual([
        'signalsTypeAll(258)',
        'types.opportunity(200)',
        'types.tension(58)',
      ]);
    });

    it('asks for the chosen time and type', () => {
      render(<HomeSignalsAll lang="en" />);
      fireEvent.click(screen.getByTestId('home-signals-time-week'));
      expect(chosen('home-signals-time')).toBe('week');
      expect(asked()).toMatchObject({ time: 'week', type: '' });
      fireEvent.click(screen.getByTestId('home-signals-type-tension'));
      expect(chosen('home-signals-type')).toBe('tension');
      expect(asked()).toMatchObject({ time: 'week', type: 'tension' });
      fireEvent.click(screen.getByTestId('home-signals-time-all'));
      fireEvent.click(screen.getByTestId('home-signals-type-__all-types__'));
      expect(asked()).toMatchObject({ time: 'all', type: '' });
    });

    it('goes back to all types when the other filters leave none of the chosen type', () => {
      // Under "this week" the server counts no tension.
      homeSignals.answer = (query) =>
        query.time === 'week'
          ? {
              facets: {
                ...facets,
                types: [{ type: 'opportunity', count: 15 }],
              },
            }
          : {};
      render(<HomeSignalsAll lang="en" />);
      fireEvent.click(screen.getByTestId('home-signals-type-tension'));
      expect(asked()?.type).toBe('tension');
      fireEvent.click(screen.getByTestId('home-signals-time-week'));
      expect(asked()).toMatchObject({ time: 'week', type: '' });
      // One type left: no type tabs to choose from.
      expect(screen.queryByTestId('home-signals-type')).toBeNull();
    });

    it('keeps the chosen type while the answer on screen is of the question before', () => {
      homeSignals.answer = (query) =>
        query.time === 'week'
          ? {
              stale: true,
              facets: {
                ...facets,
                types: [{ type: 'opportunity', count: 15 }],
              },
            }
          : {};
      render(<HomeSignalsAll lang="en" />);
      fireEvent.click(screen.getByTestId('home-signals-type-tension'));
      fireEvent.click(screen.getByTestId('home-signals-time-week'));
      expect(asked()).toMatchObject({ time: 'week', type: 'tension' });
    });

    it('reads the next page on LOAD MORE, down to the last matching signal', () => {
      render(<HomeSignalsAll lang="en" />);
      const list = screen.getByTestId('signal-list');
      expect(list.dataset.total).toBe('258');
      fireEvent.click(within(list).getByRole('button', { name: 'more' }));
      expect(homeSignals.loadedMore).toBe(1);
    });

    it('starts the list over when the order or a filter changes', () => {
      render(<HomeSignalsAll lang="en" />);
      const key = () => screen.getByTestId('signal-list').dataset.resetKey;
      const keys = [key()];
      fireEvent.click(screen.getByTestId('home-signals-sort-newest'));
      keys.push(key());
      pickSpace('zeta-lab');
      keys.push(key());
      fireEvent.click(screen.getByTestId('home-signals-time-week'));
      keys.push(key());
      fireEvent.click(screen.getByTestId('home-signals-type-tension'));
      keys.push(key());
      search('searchSignals', 'old');
      settle();
      keys.push(key());
      expect(new Set(keys).size).toBe(keys.length);
    });

    it('reads the list again after a vote', () => {
      render(<HomeSignalsAll lang="en" />);
      fireEvent.click(screen.getByRole('button', { name: 'voted' }));
      expect(homeSignals.refreshed).toBe(1);
    });

    it('says there are no open signals on an empty list', () => {
      resetHomeSignals({ signals: [], total: 0 });
      render(<HomeSignalsAll lang="en" />);
      expect(screen.getByText('signalsEmpty')).toBeTruthy();
      expect(screen.queryByTestId('home-signals-type')).toBeNull();
      expect(pickerOptions()[0]).toBe('allSpaces 0');
    });

    it('says nothing matches when the filters leave no signal', () => {
      homeSignals.answer = (query) =>
        query.time === 'week'
          ? {
              signals: [],
              total: 0,
              facets: { ...facets, time: { all: 258, week: 0, month: 100 } },
            }
          : {};
      render(<HomeSignalsAll lang="en" />);
      fireEvent.click(screen.getByTestId('home-signals-time-week'));
      expect(screen.getByText('listEmptyFiltered')).toBeTruthy();
      expect(screen.queryByText('signalsEmpty')).toBeNull();
      // The way back is still on the page.
      expect(tabs('home-signals-time')[0]).toBe('signalsTimeAll(258)');
    });

    it('shows a placeholder while the first page is read', () => {
      resetHomeSignals({ signals: [], isLoading: true });
      render(<HomeSignalsAll lang="en" />);
      expect(screen.getByTestId('home-signals-loading')).toBeTruthy();
      expect(screen.queryByText('signalsEmpty')).toBeNull();
      expect(heading()).toBe('signalsPageTitle');
    });

    it('offers a retry when the signals failed to load, with the rest of the page', () => {
      resetHomeSignals({ signals: [], error: new Error('boom') });
      render(<HomeSignalsAll lang="en" />);
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain(
        'couldNotLoad:{"section":"sectionSignals"}',
      );
      fireEvent.click(within(alert).getByRole('button'));
      expect(homeSignals.refreshed).toBe(1);
      expect(screen.getByTestId('home-signals-sort')).toBeTruthy();
      expect(screen.queryByTestId('signal-list')).toBeNull();
    });
  });

  describe('04d My adventures', () => {
    function adventuresFeed() {
      return homeFeed({
        spaces,
        quests: [
          homeQuest(),
          homeQuest({
            id: 402,
            slug: 'treasury',
            name: 'Rebalance the treasury',
            spaceSlug: 'hypha-tokenomics',
            spaceTitle: 'Hypha Tokenomics',
          }),
          // Not active: on neither Home nor this page.
          homeQuest({
            id: 403,
            slug: 'ai-architecture',
            name: 'Proposed quest sentinel',
            status: 'proposed',
            spaceSlug: 'hypha-tokenomics',
            spaceTitle: 'Hypha Tokenomics',
          }),
          homeQuest({
            id: 404,
            slug: 'old-pilot',
            name: 'Completed quest sentinel',
            status: 'completed',
          }),
        ],
        milestones: [homeMilestone()],
        tasks: [
          homeTask(),
          homeTask({
            id: 602,
            slug: 'tariff-review',
            title: 'Review the tariff sheet',
            spaceSlug: 'hypha-tokenomics',
            spaceTitle: 'Hypha Tokenomics',
          }),
        ],
      });
    }

    function groupTitles() {
      return screen
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent);
    }

    function tab(label: string) {
      return screen
        .getAllByRole('tab')
        .find((entry) => entry.textContent?.startsWith(label))!;
    }

    it('lists the three parts in order, with active quests only', () => {
      gate.feed = adventuresFeed();
      render(<HomeAdventuresAll lang="en" />);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'adventuresPageTitle:{"count":5}',
      );
      expect(groupTitles()).toEqual([
        'groupQuestsPartOf2',
        'groupMilestonesResponsible1',
        'groupTasksAssigned2',
      ]);
      expect(screen.getByText('Rebalance the treasury')).toBeTruthy();
      expect(screen.queryByText('Proposed quest sentinel')).toBeNull();
      expect(screen.queryByText('Completed quest sentinel')).toBeNull();
      expect(
        screen
          .getAllByRole('link')
          .map((link) => link.getAttribute('href'))
          .filter((href) => href?.includes('/tasks/')),
      ).toEqual([
        '/en/dho/hypha-energy/quests/quest/solar-pilot/tasks/meter-survey',
        '/en/dho/hypha-tokenomics/quests/quest/solar-pilot/tasks/tariff-review',
      ]);
    });

    it('lists the active quests the viewer is part of, leads first, with role pills', () => {
      gate.feed = homeFeed({
        spaces,
        quests: [
          homeQuest({
            id: 421,
            name: 'Member active sentinel',
            role: 'member',
          }),
          homeQuest({
            id: 422,
            name: 'Lead completed sentinel',
            status: 'completed',
            role: 'lead',
          }),
          homeQuest({ id: 423, name: 'Lead active sentinel', role: 'lead' }),
          homeQuest({
            id: 424,
            name: 'Lead proposed sentinel',
            status: 'proposed',
            role: 'lead',
          }),
          homeQuest({
            id: 425,
            name: 'Member paused sentinel',
            status: 'paused',
            role: 'member',
          }),
        ],
        milestones: [],
        tasks: [],
      });
      render(<HomeAdventuresAll lang="en" />);
      const rows = screen.getAllByTestId('home-quest-row');
      expect(
        rows.map(
          (row) => within(row).getByTestId('home-row-title').textContent,
        ),
      ).toEqual(['Lead active sentinel', 'Member active sentinel']);
      expect(rows[0]?.textContent).toContain('roleLead');
      expect(rows[1]?.textContent).toContain('roleMember');
      expect(
        rows.map((row) => row.textContent?.includes('statusActive')),
      ).toEqual([true, true]);
      // The page counts what it lists: the quests left out are in no number.
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'adventuresPageTitle:{"count":2}',
      );
      expect(tab('filterQuests').textContent).toBe('filterQuests(2)');
    });

    it('says there are no quests when none of them is active', () => {
      gate.feed = homeFeed({
        spaces,
        quests: [
          homeQuest({ id: 431, status: 'proposed' }),
          homeQuest({ id: 432, status: 'completed' }),
        ],
        milestones: [],
        tasks: [],
      });
      render(<HomeAdventuresAll lang="en" />);
      expect(screen.queryByTestId('home-quest-row')).toBeNull();
      expect(screen.getByText('questsPartOfEmpty')).toBeTruthy();
      expect(tab('filterQuests').textContent).toBe('filterQuests(0)');
    });

    it('colours the quest, milestone and task pills as Home does, and no other pill', () => {
      gate.feed = homeFeed({
        spaces,
        quests: [homeQuest({ role: 'lead' })],
        milestones: [homeMilestone()],
        tasks: [homeTask()],
      });
      render(<HomeAdventuresAll lang="en" />);
      const toned = (testId: string) =>
        [...screen.getByTestId(testId).querySelectorAll('[data-tone]')].map(
          (pill) => [pill.textContent, pill.getAttribute('data-tone')],
        );
      expect(toned('home-quest-row')).toEqual([['kindQuest', 'quest']]);
      expect(toned('home-milestone-row')).toEqual([
        ['kindMilestone', 'milestone'],
      ]);
      expect(toned('home-task-row')).toEqual([['kindTask', 'task']]);
      // The role and the status stay the neutral hairline pill.
      const quest = screen.getByTestId('home-quest-row');
      for (const text of ['roleLead', 'statusActive']) {
        const pill = within(quest).getByText(text, { selector: 'span' });
        expect(pill.getAttribute('data-tone')).toBeNull();
        expect(pill.className).toContain('text-muted-foreground');
      }
    });

    it('lists milestones and tasks closest due date first, undated last', () => {
      gate.feed = homeFeed({
        spaces,
        quests: [],
        milestones: [
          homeMilestone({ id: 531, name: 'M undated', dueDate: null }),
          homeMilestone({ id: 532, name: 'M later', dueDate: '2026-12-01' }),
          homeMilestone({ id: 533, name: 'M overdue', dueDate: '2026-11-01' }),
        ],
        tasks: [
          homeTask({ id: 631, title: 'T undated', milestoneDueDate: null }),
          homeTask({
            id: 632,
            title: 'T soon',
            milestoneDueDate: '2026-11-16',
          }),
        ],
      });
      render(<HomeAdventuresAll lang="en" />);
      const titles = (testId: string) =>
        screen
          .getAllByTestId(testId)
          .map((row) => within(row).getByTestId('home-row-title').textContent);
      expect(titles('home-milestone-row')).toEqual([
        'M overdue',
        'M later',
        'M undated',
      ]);
      expect(titles('home-task-row')).toEqual(['T soon', 'T undated']);
    });

    it('shows one kind at a time from the type tabs, with counts', () => {
      gate.feed = adventuresFeed();
      render(<HomeAdventuresAll lang="en" />);
      expect(
        screen.getAllByRole('tab').map((entry) => entry.textContent),
      ).toEqual([
        'filterAll(5)',
        'filterQuests(2)',
        'filterMilestones(1)',
        'filterTasks(2)',
      ]);
      fireEvent.click(tab('filterTasks'));
      expect(groupTitles()).toEqual(['groupTasksAssigned2']);
      expect(screen.queryByTestId('home-quest-row')).toBeNull();
      fireEvent.click(tab('filterAll'));
      expect(groupTitles()).toHaveLength(3);
    });

    it('applies search and the space picker across all three parts', () => {
      gate.feed = adventuresFeed();
      render(<HomeAdventuresAll lang="en" />);
      search('searchAdventures', 'tariff');
      expect(screen.getByText('Review the tariff sheet')).toBeTruthy();
      expect(screen.queryByText('Survey the meters')).toBeNull();
      expect(screen.getAllByText('listEmptyFiltered')).toHaveLength(2);

      search('searchAdventures', '');
      pickSpace('hypha-tokenomics');
      expect(screen.getByText('Rebalance the treasury')).toBeTruthy();
      expect(
        screen.queryByText('Ship the waiting-on-you home feed'),
      ).toBeNull();
      expect(screen.queryByTestId('home-milestone-row')).toBeNull();
    });

    it('finds milestones and tasks by the quest they belong to', () => {
      gate.feed = adventuresFeed();
      render(<HomeAdventuresAll lang="en" />);
      search('searchAdventures', 'solar pilot');
      expect(screen.getAllByTestId('home-milestone-row')).toHaveLength(1);
      expect(screen.getAllByTestId('home-task-row')).toHaveLength(2);
      expect(screen.queryByTestId('home-quest-row')).toBeNull();
    });

    it('says each part is empty when the viewer has nothing there', () => {
      gate.feed = homeFeed({ spaces, quests: [], milestones: [], tasks: [] });
      render(<HomeAdventuresAll lang="en" />);
      expect(screen.getByText('questsPartOfEmpty')).toBeTruthy();
      expect(screen.getByText('milestonesResponsibleEmpty')).toBeTruthy();
      expect(screen.getByText('tasksAssignedEmpty')).toBeTruthy();
    });

    describe('when the feed cut a list short', () => {
      /** As many quests as the feed gives at most: there may be more. */
      const feedQuests = () =>
        Array.from({ length: MEMBER_HOME_ADVENTURE_FEED_LIMIT }, (_, index) =>
          homeQuest({
            id: 1000 + index,
            slug: `quest-${index}`,
            name: `Feed quest ${index}`,
            role: 'member',
          }),
        );
      /** Every quest: the feed's, and the ones it left out. */
      const everyQuest = () => [
        ...feedQuests(),
        homeQuest({
          id: 5001,
          slug: 'beyond-lead',
          name: 'Led quest beyond the feed',
          role: 'lead',
          spaceSlug: 'hypha-tokenomics',
          spaceTitle: 'Hypha Tokenomics',
        }),
        homeQuest({
          id: 5002,
          slug: 'beyond-member',
          name: 'Member quest beyond the feed',
          role: 'member',
        }),
      ];
      const cutShortFeed = () =>
        homeFeed({
          spaces,
          quests: feedQuests(),
          milestones: [homeMilestone()],
          tasks: [homeTask()],
        });
      const group = (kind: string) =>
        screen.getByTestId(`home-adventures-adventures-${kind}`);

      it('asks for nothing more while the feed holds every list whole', () => {
        gate.feed = adventuresFeed();
        render(<HomeAdventuresAll lang="en" />);
        expect(homeAdventureDirectory.asked.length).toBeGreaterThan(0);
        expect(homeAdventureDirectory.asked.every((asked) => !asked)).toBe(
          true,
        );
      });

      it('lists every quest, past the ones the feed gives, leads first with their pills', () => {
        gate.feed = cutShortFeed();
        resetHomeAdventureDirectory({
          directory: {
            quests: everyQuest(),
            milestones: [],
            tasks: [],
            failed: [],
          },
        });
        render(<HomeAdventuresAll lang="en" />);

        expect(homeAdventureDirectory.asked.at(-1)).toBe(true);
        expect(groupTitles()[0]).toBe('groupQuestsPartOf202');
        expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
          'adventuresPageTitle:{"count":204}',
        );
        const names = within(group('quests'))
          .getAllByRole('link')
          .map((link) => link.textContent ?? '');
        expect(names).toHaveLength(202);
        // The only led quest is one the feed left out, and it is listed first.
        expect(names[0]).toContain('Led quest beyond the feed');
        expect(names[0]).toContain('roleLead');
        expect(
          names.find((name) => name.includes('Member quest beyond the feed')),
        ).toContain('roleMember');
        // Lists the feed holds whole stay the feed's.
        expect(groupTitles().slice(1)).toEqual([
          'groupMilestonesResponsible1',
          'groupTasksAssigned1',
        ]);
      });

      it('applies the type tabs, the search and the space picker to the whole list', () => {
        gate.feed = cutShortFeed();
        resetHomeAdventureDirectory({
          directory: {
            quests: everyQuest(),
            milestones: [],
            tasks: [],
            failed: [],
          },
        });
        render(<HomeAdventuresAll lang="en" />);

        expect(tab('filterQuests').textContent).toBe('filterQuests(202)');
        search('searchAdventures', 'beyond the feed');
        expect(tab('filterQuests').textContent).toBe('filterQuests(2)');
        pickSpace('hypha-tokenomics');
        expect(
          within(group('quests'))
            .getAllByRole('link')
            .map((link) => link.textContent ?? ''),
        ).toEqual([expect.stringContaining('Led quest beyond the feed')]);
      });

      it('shows the part the feed has while the whole list is read', () => {
        gate.feed = cutShortFeed();
        render(<HomeAdventuresAll lang="en" />);

        expect(homeAdventureDirectory.asked.at(-1)).toBe(true);
        expect(groupTitles()[0]).toBe('groupQuestsPartOf200');
        expect(screen.queryByRole('alert')).toBeNull();
      });

      it('says the list could not be loaded when the whole list fails, and retries both reads', () => {
        gate.feed = cutShortFeed();
        gate.refreshed = 0;
        resetHomeAdventureDirectory({ error: new Error('offline') });
        render(<HomeAdventuresAll lang="en" />);

        // A part is never shown as the whole.
        const alert = within(group('quests')).getByRole('alert');
        expect(alert.textContent).toContain(
          'couldNotLoad:{"section":"sectionQuests"}',
        );
        expect(within(group('quests')).queryAllByRole('link')).toEqual([]);
        // The lists the feed holds whole are still there.
        expect(within(group('milestones')).queryByRole('alert')).toBeNull();
        expect(within(group('tasks')).queryByRole('alert')).toBeNull();

        fireEvent.click(within(alert).getByRole('button', { name: 'retry' }));
        expect(homeAdventureDirectory.retried).toBe(1);
        expect(gate.refreshed).toBe(1);
      });

      it('names only the list the whole read could not give', () => {
        gate.feed = homeFeed({
          spaces,
          quests: feedQuests(),
          milestones: [homeMilestone()],
          tasks: Array.from(
            { length: MEMBER_HOME_ADVENTURE_FEED_LIMIT },
            (_, index) => homeTask({ id: 2000 + index, slug: `task-${index}` }),
          ),
        });
        resetHomeAdventureDirectory({
          directory: {
            quests: everyQuest(),
            milestones: [],
            tasks: [],
            failed: ['tasks'],
          },
        });
        render(<HomeAdventuresAll lang="en" />);

        expect(groupTitles()[0]).toBe('groupQuestsPartOf202');
        expect(within(group('tasks')).getByRole('alert')).toBeTruthy();
        // Milestones were whole in the feed: the feed's, not the empty answer.
        expect(groupTitles()[1]).toBe('groupMilestonesResponsible1');
      });
    });
  });
});
