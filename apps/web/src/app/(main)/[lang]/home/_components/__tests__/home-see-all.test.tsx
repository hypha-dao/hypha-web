// @vitest-environment jsdom
import * as React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemberHomeFeed } from '@hypha-platform/core/member-home-feed';

import {
  FIXED_NOW,
  MockLink,
  homeCall,
  homeFeed,
  homeMilestone,
  homeProposal,
  homeQuest,
  homeSignal,
  homeSpace,
  homeTask,
  translate,
} from './home-test-utils';

const gate = vi.hoisted(() => ({
  feed: null as MemberHomeFeed | null,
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
    refreshFeed: () => undefined,
    markVoted: () => undefined,
    greetingName: 'Vlad',
    personSlug: 'vlad',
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
  HomeSignalList: ({ signals }: { signals: Array<{ title: string }> }) => (
    <ul>
      {signals.map((signal) => (
        <li key={signal.title}>{signal.title}</li>
      ))}
    </ul>
  ),
}));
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

  it('applies the same filter to 04c signals', () => {
    gate.feed = homeFeed({
      spaces,
      signals: {
        total: 2,
        items: [
          homeSignal(),
          homeSignal({
            id: 302,
            slug: 'zeta',
            title: 'Zeta onboarding',
            spaceSlug: 'zeta-lab',
            spaceTitle: 'Zeta Lab',
          }),
        ],
      },
    });
    render(<HomeSignalsAll lang="en" />);
    pickSpace('zeta-lab');
    expect(screen.getByText('Zeta onboarding')).toBeTruthy();
    expect(
      screen.queryByText('Open office hours for space stewards'),
    ).toBeNull();
  });

  describe('04c Latest signals', () => {
    const listed = () =>
      screen.getAllByRole('listitem').map((item) => item.textContent);
    const heading = () => screen.getByRole('heading', { level: 1 }).textContent;
    const tabs = (testId: string) =>
      within(screen.getByTestId(testId))
        .getAllByRole('tab')
        .map((entry) => entry.textContent);
    const chosenSort = () =>
      screen
        .getByTestId('home-signals-sort')
        .closest('[data-value]')
        ?.getAttribute('data-value');

    function sortedFeed() {
      return homeFeed({
        spaces,
        signals: {
          total: 4,
          items: [
            homeSignal({
              id: 341,
              title: 'Raised today',
              createdAt: '2026-11-15T12:00:00.000Z',
            }),
            homeSignal({
              id: 342,
              title: 'Raised yesterday',
              createdAt: '2026-11-14T12:00:00.000Z',
            }),
            homeSignal({
              id: 343,
              title: 'Old, commented an hour ago',
              createdAt: '2026-09-20T12:00:00.000Z',
              lastCommentAt: '2026-11-15T15:20:00.000Z',
            }),
            homeSignal({
              id: 344,
              title: 'Old, mine, due tomorrow, edited today',
              assignedToViewer: true,
              dueAt: '2026-11-16T12:00:00.000Z',
              createdAt: '2026-10-01T12:00:00.000Z',
              updatedAt: '2026-11-15T16:00:00.000Z',
            }),
          ],
        },
      });
    }

    it('lists by latest activity first: the latest comment, else when it was raised', () => {
      gate.feed = sortedFeed();
      render(<HomeSignalsAll lang="en" />);
      expect(tabs('home-signals-sort')).toEqual([
        'signalsSortActivity',
        'signalsSortNewest',
      ]);
      expect(chosenSort()).toBe('activity');
      // Being assigned, a deadline or an edit no longer moves a signal up.
      expect(listed()).toEqual([
        'Old, commented an hour ago',
        'Raised today',
        'Raised yesterday',
        'Old, mine, due tomorrow, edited today',
      ]);
    });

    it('lists the newest raised first on the switch, and remembers the choice', () => {
      gate.feed = sortedFeed();
      const first = render(<HomeSignalsAll lang="en" />);
      fireEvent.click(screen.getByTestId('home-signals-sort-newest'));
      expect(chosenSort()).toBe('newest');
      expect(listed()).toEqual([
        'Raised today',
        'Raised yesterday',
        'Old, mine, due tomorrow, edited today',
        'Old, commented an hour ago',
      ]);
      // The count does not depend on the order.
      expect(heading()).toBe('signalsPageTitle:{"count":4}');
      expect(window.sessionStorage.getItem('hypha.home.signal-sort')).toBe(
        'newest',
      );

      // The page opened again in the same tab starts on the chosen order.
      first.unmount();
      render(<HomeSignalsAll lang="en" />);
      expect(chosenSort()).toBe('newest');
      expect(listed()[0]).toBe('Raised today');
      fireEvent.click(screen.getByTestId('home-signals-sort-activity'));
      expect(listed()[0]).toBe('Old, commented an hour ago');
    });

    it('keeps the search and the filters when the order changes', () => {
      gate.feed = sortedFeed();
      render(<HomeSignalsAll lang="en" />);
      search('searchSignals', 'old');
      expect(listed()).toEqual([
        'Old, commented an hour ago',
        'Old, mine, due tomorrow, edited today',
      ]);
      fireEvent.click(screen.getByTestId('home-signals-sort-newest'));
      expect(listed()).toEqual([
        'Old, mine, due tomorrow, edited today',
        'Old, commented an hour ago',
      ]);
      expect(heading()).toBe('signalsPageTitle:{"count":2}');
    });

    it('works on the first 100 of the chosen order when the feed holds more', () => {
      // What the server sends for 130 signals: the first 100 of each order.
      // The 30 oldest were commented on today, so each order has its own 100.
      const items = Array.from({ length: 130 }, (_, index) =>
        homeSignal({
          id: 1000 + index,
          slug: `signal-${index}`,
          title: `Signal ${index}`,
          createdAt: new Date(
            Date.UTC(2026, 9, 1) + index * 3_600_000,
          ).toISOString(),
          lastCommentAt:
            index < 30
              ? new Date(Date.UTC(2026, 10, 15) + index * 60_000).toISOString()
              : null,
        }),
      );
      gate.feed = homeFeed({ spaces, signals: { total: 130, items } });
      render(<HomeSignalsAll lang="en" />);
      expect(heading()).toBe('signalsPageTitle:{"count":100}');
      expect(pickerOptions()[0]).toBe('allSpaces 100');
      expect(tabs('home-signals-time')[0]).toBe('signalsTimeAll(100)');
      expect(listed()).toHaveLength(100);
      expect(listed()[0]).toBe('Signal 29');
      expect(listed()).toContain('Signal 0');
      expect(listed()).not.toContain('Signal 30');
      expect(
        screen.getByText(
          'signalsPageSubtitle signalsTruncated:{"shown":100,"total":130}',
        ),
      ).toBeTruthy();

      fireEvent.click(screen.getByTestId('home-signals-sort-newest'));
      expect(heading()).toBe('signalsPageTitle:{"count":100}');
      expect(pickerOptions()[0]).toBe('allSpaces 100');
      expect(listed()).toHaveLength(100);
      expect(listed()[0]).toBe('Signal 129');
      expect(listed().at(-1)).toBe('Signal 30');
      expect(listed()).not.toContain('Signal 0');
      expect(
        screen.getByText(
          'signalsPageSubtitle signalsTruncatedNewest:{"shown":100,"total":130}',
        ),
      ).toBeTruthy();
    });

    it('counts the loaded signals in the heading and All spaces', () => {
      gate.feed = homeFeed({
        spaces,
        signals: {
          total: 2,
          items: [
            homeSignal(),
            homeSignal({ id: 302, slug: 'second', title: 'Second signal' }),
          ],
        },
      });
      render(<HomeSignalsAll lang="en" />);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'signalsPageTitle:{"count":2}',
      );
      expect(pickerOptions()[0]).toBe('allSpaces 2');
      expect(screen.getByText('signalsPageSubtitle')).toBeTruthy();
    });

    it('says how many it shows when there are more signals than the list holds', () => {
      gate.feed = homeFeed({
        spaces,
        signals: {
          total: 137,
          items: [
            homeSignal(),
            homeSignal({ id: 302, slug: 'second', title: 'Second signal' }),
          ],
        },
      });
      render(<HomeSignalsAll lang="en" />);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'signalsPageTitle:{"count":2}',
      );
      expect(pickerOptions()[0]).toBe('allSpaces 2');
      expect(
        screen.getByText(
          'signalsPageSubtitle signalsTruncated:{"shown":2,"total":137}',
        ),
      ).toBeTruthy();
    });

    it('says there are no open signals on an empty list', () => {
      gate.feed = homeFeed({ spaces, signals: { total: 0, items: [] } });
      render(<HomeSignalsAll lang="en" />);
      expect(screen.getByText('signalsEmpty')).toBeTruthy();
      expect(screen.queryByTestId('home-signals-type')).toBeNull();
    });

    describe('time and type filters', () => {
      beforeEach(() => {
        gate.feed = homeFeed({
          spaces,
          signals: {
            total: 4,
            items: [
              homeSignal({ id: 351, title: 'Today opportunity' }),
              homeSignal({
                id: 352,
                title: 'Three weeks old tension',
                type: 'Tension',
                createdAt: '2026-10-25T12:00:00.000Z',
              }),
              homeSignal({
                id: 353,
                title: 'Two months old opportunity',
                createdAt: '2026-09-10T12:00:00.000Z',
              }),
              homeSignal({
                id: 354,
                title: 'Old tension, active yesterday',
                type: 'Tension',
                createdAt: '2026-09-01T12:00:00.000Z',
                lastCommentAt: '2026-11-14T12:00:00.000Z',
              }),
            ],
          },
        });
      });

      it('narrows to the signals active in the last week or month', () => {
        render(<HomeSignalsAll lang="en" />);
        expect(tabs('home-signals-time')).toEqual([
          'signalsTimeAll(4)',
          'signalsTimeWeek(2)',
          'signalsTimeMonth(3)',
        ]);
        fireEvent.click(screen.getByTestId('home-signals-time-week'));
        expect(listed()).toEqual([
          'Today opportunity',
          'Old tension, active yesterday',
        ]);
        fireEvent.click(screen.getByTestId('home-signals-time-month'));
        expect(listed()).toHaveLength(3);
        expect(listed()).not.toContain('Two months old opportunity');
        // The heading counts what is listed under it.
        expect(heading()).toBe('signalsPageTitle:{"count":3}');
        fireEvent.click(screen.getByTestId('home-signals-time-all'));
        expect(heading()).toBe('signalsPageTitle:{"count":4}');
      });

      it('counts in the heading what the search, space, time and type filters leave', () => {
        render(<HomeSignalsAll lang="en" />);
        expect(heading()).toBe('signalsPageTitle:{"count":4}');
        search('searchSignals', 'three weeks');
        expect(heading()).toBe('signalsPageTitle:{"count":1}');
        expect(listed()).toEqual(['Three weeks old tension']);
        search('searchSignals', '');
        fireEvent.click(screen.getByTestId('home-signals-type-tension'));
        expect(heading()).toBe('signalsPageTitle:{"count":2}');
        fireEvent.click(screen.getByTestId('home-signals-time-week'));
        expect(heading()).toBe('signalsPageTitle:{"count":1}');
        pickSpace('zeta-lab');
        expect(heading()).toBe('signalsPageTitle:{"count":0}');
        expect(screen.getByText('listEmptyFiltered')).toBeTruthy();
      });

      it('narrows to one signal type, named as the type badge names it', () => {
        render(<HomeSignalsAll lang="en" />);
        expect(tabs('home-signals-type')).toEqual([
          'signalsTypeAll(4)',
          'types.opportunity(2)',
          'types.tension(2)',
        ]);
        fireEvent.click(screen.getByTestId('home-signals-type-tension'));
        expect(listed()).toEqual([
          'Old tension, active yesterday',
          'Three weeks old tension',
        ]);
      });

      it('counts each filter by what the others leave', () => {
        render(<HomeSignalsAll lang="en" />);
        fireEvent.click(screen.getByTestId('home-signals-type-opportunity'));
        expect(tabs('home-signals-time')).toEqual([
          'signalsTimeAll(2)',
          'signalsTimeWeek(1)',
          'signalsTimeMonth(1)',
        ]);
        fireEvent.click(screen.getByTestId('home-signals-time-week'));
        expect(listed()).toEqual(['Today opportunity']);
        expect(tabs('home-signals-type')).toEqual([
          'signalsTypeAll(2)',
          'types.opportunity(1)',
          'types.tension(1)',
        ]);
      });

      it('says nothing matches when the filters leave no signal', () => {
        gate.feed = homeFeed({
          spaces,
          signals: {
            total: 1,
            items: [
              homeSignal({
                id: 361,
                title: 'Old one',
                createdAt: '2026-09-10T12:00:00.000Z',
              }),
            ],
          },
        });
        render(<HomeSignalsAll lang="en" />);
        fireEvent.click(screen.getByTestId('home-signals-time-week'));
        expect(screen.getByText('listEmptyFiltered')).toBeTruthy();
        expect(screen.queryByText('signalsEmpty')).toBeNull();
      });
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
            status: 'proposed',
            spaceSlug: 'hypha-tokenomics',
            spaceTitle: 'Hypha Tokenomics',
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

    it('lists the three parts in order, with every led quest', () => {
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

    it('lists every quest the viewer is part of, leads first, with role pills', () => {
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
      ).toEqual([
        'Lead active sentinel',
        'Lead completed sentinel',
        'Member active sentinel',
      ]);
      expect(rows.map((row) => row.textContent?.includes('roleLead'))).toEqual([
        true,
        true,
        false,
      ]);
      expect(rows[2]?.textContent).toContain('roleMember');
      expect(rows[1]?.textContent).toContain('statusCompleted');
    });

    it('colours the quest, milestone and task pills as Home does, and no other pill', () => {
      gate.feed = homeFeed({
        spaces,
        quests: [homeQuest({ status: 'completed', role: 'lead' })],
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
      for (const text of ['roleLead', 'statusCompleted']) {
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
  });
});
