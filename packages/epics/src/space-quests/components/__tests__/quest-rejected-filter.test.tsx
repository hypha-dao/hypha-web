// @vitest-environment jsdom

import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuestRecord } from '@hypha-platform/core/client';
import { SpaceQuestsSection } from '../space-quests-section';

beforeEach(() => {
  // FeedFilterMenu → Sheet → useIsMobile
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

function quest(
  partial: Partial<QuestRecord> & Pick<QuestRecord, 'slug' | 'name' | 'status'>,
): QuestRecord {
  return {
    id: 1,
    uid: 'quest_01h455vb4pex5vsknk084sn02q',
    spaceId: 1,
    spaceSlug: 'sandbox',
    spaceTitle: 'Sandbox',
    goal: '',
    scopeIn: [],
    scopeOut: [],
    scopeInMarkdown: '',
    scopeOutMarkdown: '',
    successCriteria: '',
    rewards: [],
    targetDate: null,
    leadPersonId: null,
    leadName: '',
    leadAvatarUrl: null,
    creatorPersonId: null,
    origin: { kind: 'app' as const, clientLabel: null },
    proposalDocumentId: 10,
    proposalSlug: 'proposal',
    proposalWeb3Id: 7,
    proposalStatus: null,
    acceptedAt: null,
    chatRoomId: null,
    health: {
      state: 'on_track',
      marker: 0,
      summary: '',
      updatesThisWeek: 0,
      lastUpdateAt: null,
      generatedAt: null,
      daysToTarget: null,
    },
    stewardHealthSummaries: false,
    memberUpdateAlerts: false,
    deliverablesEnabled: false,
    milestones: [],
    members: [],
    deliverables: [],
    updates: [],
    tasks: [],
    latestUpdateLine: null,
    latestUpdateAt: '2026-11-01T00:00:00.000Z',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...partial,
  };
}

function proposalUpdate(questId: number) {
  return {
    id: questId,
    questId,
    authorPersonId: 9,
    authorName: 'Vlad Hramtsov',
    authorAvatarUrl: null,
    kind: 'post' as const,
    origin: { kind: 'app' as const, clientLabel: null },
    milestoneOrder: null,
    milestoneLabel: null,
    text: 'proposed, waiting for votes',
    links: [],
    change: null,
    createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
  };
}

const active = quest({
  id: 3,
  slug: 'in-flight',
  name: 'Active quest',
  status: 'active',
  proposalStatus: 'accepted',
});
const voting = quest({
  id: 1,
  slug: 'voting',
  name: 'Voting quest',
  status: 'proposed',
  proposalStatus: 'onVoting',
  updates: [proposalUpdate(1)],
});
const rejected = quest({
  id: 2,
  slug: 'voted-down',
  name: 'Voted down',
  status: 'proposed',
  proposalStatus: 'rejected',
  proposalDocumentId: 11,
  updates: [proposalUpdate(2)],
});

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) =>
    key === 'activity.proposalRejected' ? 'proposal rejected' : key,
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    getAccessToken: async () => 'token',
  }),
  useAccessTokenReady: () => ({
    getAccessToken: async () => 'token',
    isAuthenticated: false,
    isAuthLoading: false,
    accessTokenReady: false,
  }),
}));

vi.mock('@hypha-platform/core/client', () => ({
  DirectionType: { ASC: 'asc', DESC: 'desc' },
  POLL: { BACKGROUND: 0 },
  spaceQuestDetailHref: (lang: string, space: string, slug: string) =>
    `/${lang}/dho/${space}/quests/quest/${slug}`,
  DEFAULT_SIGNAL_WORKFLOW: { statuses: [], boards: [] },
  formatQuestCalendarDate: () => '',
  isRejectedProposedQuest: (quest: {
    status: string;
    proposalStatus?: string | null;
  }) => quest.status === 'proposed' && quest.proposalStatus === 'rejected',
  questListBucket: (quest: {
    status: string;
    proposalStatus?: string | null;
  }) =>
    quest.status === 'proposed' && quest.proposalStatus === 'rejected'
      ? 'rejected'
      : quest.status,
  questHealthDisplay: () => ({
    notStarted: false,
    state: 'on_track',
    label: '',
  }),
  resolveEffectiveBoard: (board?: string | null) => board || 'general',
  useSignalWorkflow: () => ({ workflow: undefined }),
  useSpaceProposalsWeb3Rpc: () => ({ spaceProposalsIds: undefined }),
  useWithdrawnProposalsWeb3Rpc: () => ({ withdrawnProposalsIds: undefined }),
  useMe: () => ({ person: { id: 7, name: 'Ada', surname: 'Lovelace' } }),
  useSpaceBySlug: () => ({
    space: {
      slug: 'sandbox',
      leadImage: 'https://cdn.example/space.jpg',
    },
  }),
}));

vi.mock('../../../spaces/hooks/use-can-mutate-in-space.web3.rpc', () => ({
  useCanMutateInSpace: () => ({ canMutate: false }),
}));

vi.mock('../../hooks/use-space-quests', () => ({
  useSpaceQuests: () => ({
    overview: {
      quests: [active, voting, rejected],
      counts: {
        active: 1,
        proposed: 1,
        paused: 0,
        completed: 0,
        rejected: 1,
        archived: 0,
        total: 3,
      },
    },
    isLoading: false,
    error: undefined,
    refresh: vi.fn(),
  }),
  useMyQuestDrafts: () => ({ drafts: [], visible: true }),
  deleteQuestDraftRequest: vi.fn(),
  useQuestSpaceMembers: () => [],
  findQuestSpaceMember: () => null,
}));

afterEach(() => {
  cleanup();
});

describe('rejected quest tab', () => {
  it('selects Active by default and lists active quests', () => {
    render(<SpaceQuestsSection spaceSlug="sandbox" />);

    expect(
      screen.getByTestId('quest-status-active').getAttribute('data-state'),
    ).toBe('active');
    expect(
      screen.getByTestId('quest-status-proposed').getAttribute('data-state'),
    ).toBe('inactive');

    const list = screen.getByTestId('quest-list-grid');
    expect(list.textContent).toContain('Active quest');
    expect(list.textContent).not.toContain('Voting quest');
    expect(list.textContent).not.toContain('Voted down');
    expect(screen.getByTestId('quest-card-in-flight')).toBeTruthy();
    expect(screen.queryByTestId('quest-card-voting')).toBeNull();
  });

  it('lists a rejected proposal under Rejected and not under On voting', () => {
    render(<SpaceQuestsSection spaceSlug="sandbox" />);

    const tabs = screen.getByTestId('quest-status-tabs');
    const search = screen.getByTestId('search-quests-input');
    expect(tabs.compareDocumentPosition(search)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.queryByTestId('quest-board')).toBeNull();
    expect(screen.getByTestId('quest-status-proposed').textContent).toContain(
      'filters.onVoting',
    );
    expect(
      ['proposed', 'active', 'paused', 'completed', 'rejected'].map(
        (key) => screen.getByTestId(`quest-status-${key}`).textContent,
      ),
    ).toEqual([
      expect.stringContaining('filters.onVoting'),
      expect.stringContaining('filters.active'),
      expect.stringContaining('filters.paused'),
      expect.stringContaining('filters.completed'),
      expect.stringContaining('filters.rejected'),
    ]);

    fireEvent.mouseDown(screen.getByTestId('quest-status-proposed'));
    const votingList = screen.getByTestId('quest-list-grid');
    expect(votingList.textContent).toContain('Voting quest');
    expect(votingList.textContent).not.toContain('Voted down');
    expect(votingList.textContent).not.toContain('Active quest');
    expect(screen.getByTestId('quest-card-voting').textContent).toContain(
      'Vlad · 3h ago: proposed, waiting for votes',
    );

    fireEvent.mouseDown(screen.getByTestId('quest-status-rejected'));
    const card = screen.getByTestId('quest-card-voted-down');
    expect(screen.getByTestId('quest-list-grid').contains(card)).toBe(true);
    expect(screen.queryByTestId('quest-card-voting')).toBeNull();
    expect(card.textContent).toContain('Voted down');
    expect(card.textContent).toContain('questStatus.rejected');
    expect(card.textContent).toContain('Vlad · 3h ago: proposal rejected');
    expect(card.textContent).not.toContain('questStatus.proposed');
    expect(card.textContent).not.toContain('waiting for votes');
    expect(card.textContent).not.toMatch(/On track|Off track|Not started/);
    expect(card.querySelector('img')).toBeNull();
    expect(screen.queryByTestId('quest-card-image-voted-down')).toBeNull();
  });
});
