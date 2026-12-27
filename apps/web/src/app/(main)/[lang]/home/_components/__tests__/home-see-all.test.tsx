// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
  useTranslations: () => translate,
  useNow: () => FIXED_NOW,
  useLocale: () => 'en',
  useFormatter: () => ({
    relativeTime: () => '12m ago',
    dateTime: () => '5:30 PM',
    dateTimeRange: () => '4:00–5:00 PM',
  }),
}));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock('@hypha-platform/epics', () => ({
  SPACE_SECTION_NAV_ICONS: {
    agreements: () => <svg data-testid="section-icon-agreements" />,
    quests: () => <svg data-testid="section-icon-quests" />,
    coherence: () => <svg data-testid="section-icon-coherence" />,
    calendar: () => <svg data-testid="section-icon-calendar" />,
  },
  resolveSpaceDisplayLogoUrl: () => null,
}));
vi.mock('@hypha-platform/core/client', () => ({
  DOCUMENT_LABEL_BADGE_KEYS: {},
  normalizeProposalDocumentLabel: (label?: string) => label ?? null,
  spaceQuestDetailHref: (
    lang: string,
    space: string,
    quest: string,
    ...rest: string[]
  ) => [`/${lang}/dho/${space}/quests/quest/${quest}`, ...rest].join('/'),
}));

type StubOption = { value: string; label: string; count?: number };

/** The toolbar search, space picker and type tabs, reduced to native controls. */
vi.mock('@hypha-platform/ui', () => ({
  Tabs: ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (value: string) => void;
    children: React.ReactNode;
  }) => (
    <div
      data-value={value}
      onClick={(event) => {
        const next = (event.target as HTMLElement)
          .closest('[data-tab-value]')
          ?.getAttribute('data-tab-value');
        if (next) onValueChange(next);
      }}
    >
      {children}
    </div>
  ),
  ScrollableTabsList: ({ children }: { children: React.ReactNode }) => (
    <div role="tablist">{children}</div>
  ),
  TabsTrigger: ({
    value,
    children,
  }: {
    value: string;
    children: React.ReactNode;
  }) => (
    <button type="button" role="tab" data-tab-value={value}>
      {children}
    </button>
  ),
  ExpandableToolbarSearch: ({
    value,
    onChange,
    placeholder,
  }: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
  }) => (
    <input
      aria-label={placeholder}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
  Combobox: ({
    options,
    initialValue,
    onChange,
  }: {
    options: StubOption[];
    initialValue: string;
    onChange: (value: string) => void;
  }) => (
    <select
      aria-label="space-picker"
      value={initialValue}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {`${option.label} ${option.count}`}
        </option>
      ))}
    </select>
  ),
}));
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
vi.mock('../home-signals', () => ({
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

  it('lists 04c signals with the closest deadline first, then newest', () => {
    gate.feed = homeFeed({
      spaces,
      signals: {
        total: 3,
        items: [
          homeSignal({ id: 341, title: 'Newest, no deadline', dueAt: null }),
          homeSignal({
            id: 342,
            title: 'Due later',
            dueAt: '2026-11-30T12:00:00.000Z',
          }),
          homeSignal({
            id: 343,
            title: 'Due soon',
            dueAt: '2026-11-17T12:00:00.000Z',
          }),
        ],
      },
    });
    render(<HomeSignalsAll lang="en" />);
    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent),
    ).toEqual(['Due soon', 'Due later', 'Newest, no deadline']);
  });

  it('counts the same 7-day signals in the 04c heading and All spaces', () => {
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

  it('says how many 04c shows when the 7-day window outgrows the list', () => {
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

  it('says there were no signals in the last 7 days on an empty 04c', () => {
    gate.feed = homeFeed({ spaces, signals: { total: 0, items: [] } });
    render(<HomeSignalsAll lang="en" />);
    expect(screen.getByText('signalsEmpty')).toBeTruthy();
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
      expect(rows.map((row) => row.querySelector('p')?.textContent)).toEqual([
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
          .map((row) => row.querySelector('p')?.textContent);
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
