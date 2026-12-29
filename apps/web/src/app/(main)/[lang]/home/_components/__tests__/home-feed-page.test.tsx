// @vitest-environment jsdom
import * as React from 'react';
import {
  cleanup,
  render,
  screen,
  waitFor,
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
  homeQuest,
  homeSignal,
  homeTask,
  translate,
} from './home-test-utils';

const gate = vi.hoisted(() => ({
  phase: 'ready' as string,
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
  getDhoPathOverview: (lang: string, slug: string) =>
    `/${lang}/dho/${slug}/overview`,
  readRecentSpaceSlugs: () => [],
  subscribeRecentSpaceSlugs: () => () => undefined,
}));
vi.mock('@hypha-platform/epics/safe-image-url', () => ({
  isSafeImageUrl: () => true,
}));
vi.mock('@hypha-platform/epics/member-home-mark', () => ({
  MemberHomeMark: () => <svg data-testid="member-home-mark" />,
}));
vi.mock('@hypha-platform/epics/member-home-closest', () => ({
  MemberHomeClosestSkeleton: () => (
    <div data-testid="sensing-skeleton">sensing-skeleton</div>
  ),
  MemberHomeClosest: ({
    people,
  }: {
    people: Array<{ id: number; name: string | null }>;
  }) => (
    <nav data-testid="sensing-row" aria-label="Sensing who is around">
      {people.map((person) => (
        <span key={person.id}>{person.name}</span>
      ))}
    </nav>
  ),
}));
vi.mock('next/dynamic', async () => {
  const closest = await import('@hypha-platform/epics/member-home-closest');
  return {
    default: () => closest.MemberHomeClosest,
  };
});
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
vi.mock('../home-shell', () => ({
  useHomeGate: () => ({
    phase: gate.phase,
    feed: gate.feed,
    retry: () => undefined,
    refreshFeed: () => undefined,
    markVoted: () => undefined,
    greetingName: 'Vlad',
    personSlug: 'vlad',
  }),
  useHomeGreetingKey: () => 'greetingAfternoon',
  HomeShell: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="home-shell">{children}</div>
  ),
  HomeGateFallback: ({ phase }: { phase: string }) => (
    <div data-testid="home-gate">{phase}</div>
  ),
  useHomeOpenChat: () => async () => false,
}));
vi.mock('../home-signals', () => ({
  HomeSignalsSection: ({
    total,
    signals,
  }: {
    total: number;
    signals: Array<{ id: number; title: string }>;
  }) => (
    <section>
      <h2 id="new-signals">{`signalsThisWeekTitle:${total}`}</h2>
      {signals.map((signal) => (
        <p key={signal.id} data-testid="home-signal-title">
          {signal.title}
        </p>
      ))}
    </section>
  ),
}));
vi.mock('../home-proposal-modal', () => ({ HomeProposalModal: () => null }));
vi.mock('../use-home-feed', () => ({
  useHomeRecommendations: () => ({
    recommendations: {
      spaces: [
        {
          id: 801,
          slug: 'commons-finance-lab',
          title: 'Commons Finance Lab',
          description: 'Shared treasuries.',
          logo: null,
          leadImage: null,
          memberCount: 27,
          openQuestCount: 4,
        },
      ],
    },
    error: null,
    isLoading: false,
    retry: () => undefined,
  }),
}));

import { HomeFeedPage } from '../home-feed-page';

function sectionIds() {
  return screen
    .getAllByRole('heading', { level: 2 })
    .map((heading) => heading.id)
    .filter(Boolean);
}

describe('HomeFeedPage', () => {
  beforeEach(() => {
    gate.phase = 'ready';
    gate.feed = homeFeed();
  });
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, '', window.location.pathname);
  });

  it('renders the member Home with My adventures right after Proposals and no opportunities', () => {
    render(<HomeFeedPage lang="en" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'greetingAfternoon:{"name":"Vlad"}',
    );
    expect(screen.queryByText('greetingSubtitle')).toBeNull();
    expect(screen.queryByText('newUserSubtitle')).toBeNull();
    expect(sectionIds()).toEqual([
      'your-spaces',
      'waiting-on-you',
      'proposals',
      'my-adventures',
      'calls-this-week',
      'new-signals',
    ]);
    expect(document.body.textContent).not.toMatch(/opportunit/i);
  });

  it('shows the production greeting mark and sensing row from feed.connections', async () => {
    gate.feed = homeFeed({
      connections: [
        {
          id: 21,
          slug: 'ada',
          name: 'Ada',
          surname: 'Lovelace',
          nickname: null,
          avatarUrl: null,
          sharedSpaceCount: 2,
        },
        {
          id: 22,
          slug: 'grace',
          name: 'Grace',
          surname: 'Hopper',
          nickname: null,
          avatarUrl: null,
          sharedSpaceCount: 1,
        },
      ],
    });
    render(<HomeFeedPage lang="en" />);
    expect(screen.getByTestId('home-greeting-mark')).toBeTruthy();
    expect(screen.getByTestId('member-home-mark')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByTestId('sensing-row')).toBeTruthy();
    });
    expect(screen.getByText('Ada')).toBeTruthy();
    expect(screen.getByText('Grace')).toBeTruthy();
  });

  it('opens a member space in the same tab', () => {
    render(<HomeFeedPage lang="en" />);
    const card = screen.getByTestId('home-space-card');
    expect(card.getAttribute('href')).toBe('/en/dho/hypha-platform/overview');
    expect(card.getAttribute('target')).toBeNull();
    expect(card.textContent).toContain('spaceActive:{"time":"12m ago"}');
  });

  it('shows frame 02 when only proposals are empty', () => {
    gate.feed = homeFeed({ proposals: [] });
    render(<HomeFeedPage lang="en" />);
    expect(screen.getByText('proposalsEmptyTitle')).toBeTruthy();
    expect(sectionIds()).toEqual([
      'your-spaces',
      'waiting-on-you',
      'proposals',
      'my-adventures',
      'calls-this-week',
      'new-signals',
    ]);
  });

  it('collapses to one line when proposals, signals and quests are all empty', () => {
    gate.feed = homeFeed({
      proposals: [],
      signals: { total: 0, items: [] },
      quests: [homeQuest({ status: 'completed' })],
    });
    render(<HomeFeedPage lang="en" />);
    expect(screen.getByTestId('home-nothing-waiting').textContent).toContain(
      'nothingWaiting',
    );
    expect(sectionIds()).toEqual([
      'your-spaces',
      'waiting-on-you',
      'calls-this-week',
    ]);
  });

  it('splits My adventures into quests led, milestones owned and tasks assigned', () => {
    gate.feed = homeFeed({
      quests: [homeQuest()],
      milestones: [homeMilestone()],
      tasks: [homeTask()],
    });
    render(<HomeFeedPage lang="en" />);
    const adventures = screen
      .getByRole('heading', { level: 2, name: /myAdventuresTitle/ })
      .closest('section')!;
    expect(
      within(adventures).getByRole('heading', { level: 2 }).textContent,
    ).toBe('myAdventuresTitle:{"count":3}');
    expect(
      within(adventures)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual([
      'groupQuestsPartOf1',
      'groupMilestonesResponsible1',
      'groupTasksAssigned1',
    ]);
    expect(
      within(adventures)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      '/en/home/adventures',
      '/en/dho/hypha-platform/quests/quest/waiting-feed',
      '/en/dho/hypha-energy/quests/quest/solar-pilot',
      '/en/dho/hypha-energy/quests/quest/solar-pilot/tasks/meter-survey',
    ]);
  });

  it('lists quests the viewer leads before the ones they are a member of, with role pills', () => {
    gate.feed = homeFeed({
      quests: [
        homeQuest({ id: 411, name: 'Member quest sentinel', role: 'member' }),
        homeQuest({ id: 412, name: 'Lead quest sentinel', role: 'lead' }),
      ],
    });
    render(<HomeFeedPage lang="en" />);
    const rows = screen.getAllByTestId('home-quest-row');
    expect(rows.map((row) => row.querySelector('p')?.textContent)).toEqual([
      'Lead quest sentinel',
      'Member quest sentinel',
    ]);
    expect(rows[0]?.textContent).toContain('roleLead');
    expect(rows[1]?.textContent).toContain('roleMember');
    expect(
      screen.getByRole('heading', { level: 3, name: /groupQuestsPartOf/ })
        .textContent,
    ).toBe('groupQuestsPartOf2');
  });

  it('ignores a malformed hash and opens old My quests links on My adventures', async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
      scrolled.push(this.id);
    };
    window.history.replaceState(null, '', '#%E0');
    render(<HomeFeedPage lang="en" />);
    expect(sectionIds()).toContain('my-adventures');
    cleanup();

    window.history.replaceState(null, '', '#my-quests');
    render(<HomeFeedPage lang="en" />);
    await waitFor(() => expect(scrolled).toEqual(['my-adventures']));
    cleanup();

    window.history.replaceState(null, '', '#calls-today');
    render(<HomeFeedPage lang="en" />);
    await waitFor(() =>
      expect(scrolled).toEqual(['my-adventures', 'calls-this-week']),
    );
  });

  it('puts the closest due date first in every dated Home list', () => {
    gate.feed = homeFeed({
      signals: {
        total: 3,
        items: [
          homeSignal({ id: 321, title: 'No deadline', dueAt: null }),
          homeSignal({
            id: 322,
            title: 'Due later',
            dueAt: '2026-11-28T12:00:00.000Z',
          }),
          homeSignal({
            id: 323,
            title: 'Due soon',
            dueAt: '2026-11-16T12:00:00.000Z',
          }),
        ],
      },
      quests: [
        homeQuest({
          id: 421,
          name: 'Lead later',
          targetDate: '2026-12-20',
          milestones: [],
        }),
        homeQuest({
          id: 422,
          name: 'Lead undated',
          targetDate: null,
          milestones: [],
        }),
        homeQuest({
          id: 423,
          name: 'Lead soon',
          targetDate: '2026-11-18',
          milestones: [],
        }),
        homeQuest({
          id: 424,
          name: 'Member soonest',
          role: 'member',
          targetDate: '2026-11-16',
          milestones: [],
        }),
      ],
      milestones: [
        homeMilestone({ id: 521, name: 'Milestone undated', dueDate: null }),
        homeMilestone({
          id: 522,
          name: 'Milestone later',
          dueDate: '2026-12-01',
        }),
        homeMilestone({
          id: 523,
          name: 'Milestone overdue',
          dueDate: '2026-11-01',
        }),
      ],
      tasks: [
        homeTask({
          id: 621,
          title: 'Task later',
          milestoneDueDate: '2026-12-01',
        }),
        homeTask({ id: 622, title: 'Task undated', milestoneDueDate: null }),
        homeTask({
          id: 623,
          title: 'Task soon',
          milestoneDueDate: '2026-11-17',
        }),
      ],
    });
    render(<HomeFeedPage lang="en" />);
    const titles = (testId: string) =>
      screen
        .getAllByTestId(testId)
        .map((row) => row.querySelector('p')?.textContent ?? row.textContent);
    expect(titles('home-signal-title')).toEqual([
      'Due soon',
      'Due later',
      'No deadline',
    ]);
    expect(titles('home-quest-row')).toEqual([
      'Lead soon',
      'Lead later',
      'Lead undated',
      'Member soonest',
    ]);
    expect(titles('home-milestone-row')).toEqual([
      'Milestone overdue',
      'Milestone later',
      'Milestone undated',
    ]);
    expect(titles('home-task-row')).toEqual([
      'Task soon',
      'Task later',
      'Task undated',
    ]);
  });

  it('shows only active quests on Home, with the role pill and no status tag', () => {
    gate.feed = homeFeed({
      quests: [
        homeQuest({ id: 431, name: 'Active lead', role: 'lead' }),
        homeQuest({ id: 432, name: 'Paused quest', status: 'paused' }),
        homeQuest({ id: 433, name: 'Active member', role: 'member' }),
      ],
    });
    render(<HomeFeedPage lang="en" />);
    const rows = screen.getAllByTestId('home-quest-row');
    expect(rows.map((row) => row.querySelector('p')?.textContent)).toEqual([
      'Active lead',
      'Active member',
    ]);
    expect(rows[0]?.textContent).toContain('roleLead');
    expect(rows[1]?.textContent).toContain('roleMember');
    for (const row of rows) {
      expect(row.textContent).not.toContain('statusActive');
    }
  });

  it('marks Your spaces, Proposals, My adventures and Calls today with the nav icons', () => {
    gate.feed = homeFeed({
      milestones: [homeMilestone()],
    });
    render(<HomeFeedPage lang="en" />);
    const header = (id: string) => document.getElementById(id)!.closest('h2')!;
    expect(
      header('your-spaces').querySelector('svg.lucide-layout-grid'),
    ).not.toBeNull();
    expect(
      within(header('proposals')).getByTestId('section-icon-agreements'),
    ).toBeTruthy();
    expect(
      within(header('my-adventures')).getByTestId('section-icon-quests'),
    ).toBeTruthy();
    expect(
      within(header('calls-this-week')).getByTestId('section-icon-calendar'),
    ).toBeTruthy();
  });

  it("lists this week's calls, today first, without the ones that ended", () => {
    gate.feed = homeFeed({
      calls: [
        homeCall({
          id: 'wednesday',
          title: 'Wednesday sync',
          startsAt: '2026-11-18T09:00:00.000Z',
          endsAt: '2026-11-18T10:00:00.000Z',
        }),
        homeCall({
          id: 'ended-today',
          title: 'Ended this morning',
          startsAt: '2026-11-15T09:00:00.000Z',
          endsAt: '2026-11-15T10:00:00.000Z',
        }),
        homeCall({
          id: 'tonight',
          title: 'Tonight call',
          startsAt: '2026-11-15T19:00:00.000Z',
          endsAt: '2026-11-15T20:00:00.000Z',
        }),
      ],
    });
    render(<HomeFeedPage lang="en" />);
    expect(document.getElementById('calls-this-week')?.textContent).toContain(
      'callsThisWeekTitle:{"count":2}',
    );
    expect(
      screen
        .getAllByTestId('home-call-row')
        .map((row) => row.querySelector('p')?.textContent),
    ).toEqual(['Tonight call', 'Wednesday sync']);
  });

  it('keeps the three parts with a quiet line for each empty one', () => {
    gate.feed = homeFeed({
      quests: [homeQuest({ status: 'completed' })],
      milestones: [],
      tasks: [homeTask()],
    });
    render(<HomeFeedPage lang="en" />);
    expect(screen.getByText('questsPartOfEmpty')).toBeTruthy();
    expect(screen.getByText('milestonesResponsibleEmpty')).toBeTruthy();
    expect(screen.queryByText('tasksAssignedEmpty')).toBeNull();
    expect(screen.getAllByTestId('home-task-row')).toHaveLength(1);
    expect(screen.queryByTestId('home-quest-row')).toBeNull();
  });

  it('shows one My adventures empty card when there is nothing in any part', () => {
    gate.feed = homeFeed({
      proposals: [],
      signals: { total: 1, items: [homeSignal()] },
      quests: [],
      milestones: [],
      tasks: [],
    });
    render(<HomeFeedPage lang="en" />);
    expect(screen.queryByTestId('home-nothing-waiting')).toBeNull();
    const adventures = screen
      .getByRole('heading', { level: 2, name: /myAdventuresTitle/ })
      .closest('section')!;
    expect(within(adventures).getByText('adventuresEmpty')).toBeTruthy();
    expect(within(adventures).getByTestId('home-coming-soon').textContent).toBe(
      'browseQuestsComingSoon',
    );
    expect(within(adventures).queryAllByRole('heading', { level: 3 })).toEqual(
      [],
    );
    expect(
      within(adventures)
        .queryAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/en/home/adventures']);
  });

  it('counts milestones and tasks when deciding nothing is waiting', () => {
    gate.feed = homeFeed({
      proposals: [],
      signals: { total: 0, items: [] },
      quests: [],
      milestones: [homeMilestone()],
      tasks: [],
    });
    render(<HomeFeedPage lang="en" />);
    expect(screen.queryByTestId('home-nothing-waiting')).toBeNull();
    expect(sectionIds()).toContain('my-adventures');
  });

  it('shows the new-user Home (03) to a person in no space', () => {
    gate.feed = homeFeed({
      spaces: [],
      proposals: [],
      calls: [],
      signals: { total: 0, items: [] },
      quests: [],
    });
    render(<HomeFeedPage lang="en" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'newUserGreeting:{"name":"Vlad"}',
    );
    expect(sectionIds()).toEqual(['spaces-for-you', 'quests-for-you']);
    const steps = screen.getAllByTestId('home-getting-started-step');
    expect(
      steps.map(
        (step) => step.querySelector('a')?.getAttribute('href') ?? null,
      ),
    ).toEqual(['/en/profile/vlad/edit', '/en/network', null]);
    expect(steps[2]?.textContent).toContain('stepQuestsTitle');
    expect(within(steps[2]!).getByTestId('home-coming-soon').textContent).toBe(
      'comingSoon',
    );
    expect(
      screen.getByText('Commons Finance Lab', { selector: 'h3' }),
    ).toBeTruthy();
    expect(document.body.textContent).not.toContain('callsThisWeekTitle');
  });

  it('shows Quests for you as Coming soon on 03, with no quest cards or links', () => {
    gate.feed = homeFeed({
      spaces: [],
      proposals: [],
      calls: [],
      signals: { total: 0, items: [] },
      quests: [],
    });
    render(<HomeFeedPage lang="en" />);
    const heading = screen.getByRole('heading', {
      level: 2,
      name: 'questsForYou',
    });
    const section = heading.closest('section')!;
    expect(within(section).getByText('questsComingSoonTitle')).toBeTruthy();
    expect(within(section).getByTestId('home-coming-soon').textContent).toBe(
      'comingSoon',
    );
    expect(within(section).queryAllByRole('link')).toHaveLength(0);
    expect(document.body.textContent).not.toContain('viewQuest');
  });

  it('hands a signed-out visitor to the gate instead of Home', () => {
    gate.phase = 'signed-out';
    gate.feed = null;
    render(<HomeFeedPage lang="en" />);
    expect(screen.getByTestId('home-gate').textContent).toBe('signed-out');
    expect(screen.queryByTestId('home-shell')).toBeNull();
  });
});
