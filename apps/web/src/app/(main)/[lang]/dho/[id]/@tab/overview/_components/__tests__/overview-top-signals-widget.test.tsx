// @vitest-environment jsdom
import * as React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Coherence } from '@hypha-platform/core/client';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: { count?: number }) => {
    if (key === 'topSignalsCreatedBy') return 'Created by';
    if (key === 'topSignalsComments') return `${values?.count ?? 0} comments`;
    return key;
  },
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const topSignal = {
  id: 11,
  creatorId: 7,
  createdAt: new Date(),
  updatedAt: new Date(Date.now() + 60_000),
  type: 'Insight',
  priority: 'medium',
  title: 'A loud idea',
  description: 'Worth the space looking at this week.',
  slug: 'loud-idea',
  archived: false,
  tags: [],
  messages: 3,
  dueAt: null,
  progressStatus: null,
  board: null,
  assigneeIds: [],
  assigneeAcknowledgedAt: {},
  deadlineNotifyState: {},
  indicativePayouts: [],
  leadImage: null,
  videoUrl: null,
  attachments: [],
  sharedWithNetwork: false,
  source: null,
  externalId: null,
  capitals: [],
  upvotes: {
    totalVotingPower: '0',
    upvoteCount: 4,
    downvoteCount: 1,
    upVotingPower: '0',
    downVotingPower: '0',
    netVoteCount: 3,
    tokenDecimals: 0,
    voters: [],
    myUpvote: null,
  },
} satisfies Coherence;

vi.mock('@hypha-platform/core/client', () => ({
  useMe: () => ({ person: { id: 1 } }),
  useFindCoherences: () => ({
    coherences: [topSignal],
    isLoading: false,
    error: null,
    refresh: vi.fn(),
  }),
  useSpaceBySlug: () => ({ space: { slug: 'demo', web3SpaceId: 42 } }),
  usePersonById: () => ({
    person: {
      id: 7,
      name: 'Ada',
      surname: 'Lovelace',
      avatarUrl: 'https://example.test/ada.png',
    },
    isLoading: false,
  }),
  stripMarkdownToPlain: (value: string) => value,
  signalListUpvoteSummaryState: () => 'ready',
}));

vi.mock('@hypha-platform/epics', () => ({
  PersonAvatar: (props: {
    shape?: string;
    className?: string;
    avatarSrc?: string;
    userName?: string;
  }) => (
    <img
      data-testid="top-signal-creator-avatar"
      data-shape={props.shape}
      className={props.className}
      src={props.avatarSrc}
      alt={props.userName ?? ''}
    />
  ),
  SignalUpvoteButton: (props: { slug?: string | null }) => (
    <button
      type="button"
      data-testid="signal-upvote-button"
      data-slug={props.slug}
    >
      vote
    </button>
  ),
  ActionGate: ({ children }: { children: React.ReactNode }) => children,
  SignalCategoryTag: () => <span>Insight</span>,
  getSignalPath: () => '/en/dho/demo/coherence/loud-idea',
  SPACE_SECTION_NAV_ICONS: {
    coherence: (props: { className?: string }) => (
      <svg data-testid="signals-icon" className={props.className} />
    ),
  },
  signalVotingSpaceId: (space: { web3SpaceId?: number | null } | null) =>
    space?.web3SpaceId ?? null,
  useSignalVotingMode: () => ({
    votingMode: 'one-member-one-vote',
    status: 'ready',
    retry: () => undefined,
  }),
  useSignalSpaceMembership: () => ({
    isNonMember: false,
    isMembershipPending: false,
  }),
  useSignalCreatorMeta: () => ({ creatorDisplayName: 'Ada Lovelace' }),
}));

vi.mock('@web/hooks/use-members', () => ({
  useMembers: () => ({
    persons: { data: [{ id: 1 }] },
    isLoading: false,
  }),
}));

import { OverviewTopSignalsWidget } from '../overview-top-signals-widget';

const widgetSource = readFileSync(
  resolve(__dirname, '../overview-top-signals-widget.tsx'),
  'utf8',
);

afterEach(cleanup);

describe('OverviewTopSignalsWidget cards', () => {
  it('reuses the Signals-page upvote button and keeps votes off the card link', () => {
    expect(widgetSource).toContain('<SignalUpvoteButton');
    expect(widgetSource).not.toContain('SignalUpvoteControl');
    expect(widgetSource).toContain('kind="upvote"');
    expect(widgetSource).toContain('useSignalVotingMode');
    expect(widgetSource).toContain(
      "after:absolute after:inset-0 after:content-['']",
    );
    expect(widgetSource).toContain('event.stopPropagation()');

    render(
      <OverviewTopSignalsWidget
        spaceSlug="demo"
        home="/en/dho/demo"
        locale="en"
      />,
    );
    const vote = screen.getByTestId('signal-upvote-button');
    expect(vote.getAttribute('data-slug')).toBe('loud-idea');
    expect(vote.closest('a')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'A loud idea' }).getAttribute('href'),
    ).toBe('/en/dho/demo/coherence/loud-idea');
  });

  it('shows the creator portrait and name and omits the updated timestamp', () => {
    expect(widgetSource).not.toContain("t('topSignalsUpdated'");
    expect(widgetSource).not.toContain("t('topSignalsCreated'");
    expect(widgetSource).toContain("t('topSignalsCreatedBy')");
    expect(widgetSource).toContain('usePersonById');
    expect(widgetSource).toContain('useSignalCreatorMeta');

    render(
      <OverviewTopSignalsWidget
        spaceSlug="demo"
        home="/en/dho/demo"
        locale="en"
      />,
    );
    expect(screen.getByText('Created by Ada Lovelace')).toBeTruthy();
    expect(screen.queryByText(/updated/i)).toBeNull();
    const avatar = screen.getByTestId('top-signal-creator-avatar');
    expect(avatar.getAttribute('data-shape')).toBe('circle');
    expect(avatar.getAttribute('src')).toBe('https://example.test/ada.png');
    expect(avatar.className).toMatch(/\brounded-full\b/);
  });
});
