// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemberHomeFeed } from '@hypha-platform/core/member-home-feed';

import {
  FIXED_NOW,
  MockLink,
  homeFeed,
  homeQuest,
  homeSignal,
  translate,
} from './home-test-utils';

const gate = vi.hoisted(() => ({
  phase: 'ready' as string,
  feed: null as MemberHomeFeed | null,
  recommendationArgs: [] as unknown[],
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
  resolveSpaceDisplayLogoUrl: () => null,
  getDhoPathOverview: (lang: string, slug: string) =>
    `/${lang}/dho/${slug}/overview`,
  readRecentSpaceSlugs: () => [],
  subscribeRecentSpaceSlugs: () => () => undefined,
}));
vi.mock('@hypha-platform/epics/safe-image-url', () => ({
  isSafeImageUrl: () => true,
}));
vi.mock('@hypha-platform/core/client', () => ({
  DOCUMENT_LABEL_BADGE_KEYS: {},
  normalizeProposalDocumentLabel: (label?: string) => label ?? null,
  spaceQuestDetailHref: (lang: string, space: string, quest: string) =>
    `/${lang}/dho/${space}/quests/quest/${quest}`,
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
}));
vi.mock('../home-signals', () => ({
  HomeSignalsSection: ({ total }: { total: number }) => (
    <section>
      <h2 id="new-signals">{`signalsThisWeekTitle:${total}`}</h2>
    </section>
  ),
}));
vi.mock('../home-proposal-modal', () => ({ HomeProposalModal: () => null }));
vi.mock('../use-home-feed', () => ({
  useHomeRecommendations: (args: unknown) => {
    gate.recommendationArgs.push(args);
    return {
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
        quests: [
          {
            id: 802,
            slug: 'treasury-dashboard',
            name: 'Prototype a shared-treasury dashboard',
            goal: 'A clear view of pooled funds.',
            rewards: [{ amount: '400', symbol: 'USDC' }],
            milestoneCount: 3,
            spaceSlug: 'commons-finance-lab',
            spaceTitle: 'Commons Finance Lab',
            spaceLogo: null,
          },
        ],
      },
      error: null,
      isLoading: false,
      retry: () => undefined,
    };
  },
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
    gate.recommendationArgs = [];
  });
  afterEach(cleanup);

  it('renders the member Home in the 01d order with no opportunities', () => {
    render(<HomeFeedPage lang="en" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'greetingAfternoon:{"name":"Vlad"}',
    );
    expect(screen.getByText('greetingSubtitle')).toBeTruthy();
    expect(sectionIds()).toEqual([
      'your-spaces',
      'waiting-on-you',
      'proposals',
      'calls-today',
      'new-signals',
      'my-quests',
    ]);
    expect(document.body.textContent).not.toMatch(/opportunit/i);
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
    expect(sectionIds()).toContain('new-signals');
    expect(sectionIds()).toContain('my-quests');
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
      'calls-today',
    ]);
  });

  it('keeps each empty state in place when only some lists are empty', () => {
    gate.feed = homeFeed({
      proposals: [],
      signals: { total: 1, items: [homeSignal()] },
      quests: [],
    });
    render(<HomeFeedPage lang="en" />);
    expect(screen.queryByTestId('home-nothing-waiting')).toBeNull();
    expect(screen.getByText('questsEmpty')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'browseQuests' }).getAttribute('href'),
    ).toBe('/en/network/quests');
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
    expect(document.body.textContent).not.toContain('callsTodayTitle');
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
    expect(
      screen.queryByText('Prototype a shared-treasury dashboard'),
    ).toBeNull();
    expect(document.body.textContent).not.toContain('viewQuest');
    expect(gate.recommendationArgs).toContainEqual(
      expect.objectContaining({ quests: 0 }),
    );
  });

  it('hands a signed-out visitor to the gate instead of Home', () => {
    gate.phase = 'signed-out';
    gate.feed = null;
    render(<HomeFeedPage lang="en" />);
    expect(screen.getByTestId('home-gate').textContent).toBe('signed-out');
    expect(screen.queryByTestId('home-shell')).toBeNull();
  });
});
