import * as React from 'react';
import type {
  MemberHomeCall,
  MemberHomeFeed,
  MemberHomeMilestone,
  MemberHomeProposal,
  MemberHomeQuest,
  MemberHomeSignal,
  MemberHomeSpace,
  MemberHomeTask,
} from '@hypha-platform/core/member-home-feed';

export const FIXED_NOW = new Date('2026-11-15T16:20:00.000Z');

/** Renders `key` or `key:{"count":2}` so tests can assert on keys and values. */
export function translate(key: string, values?: Record<string, unknown>) {
  return values ? `${key}:${JSON.stringify(values)}` : key;
}

export function MockLink({
  href,
  children,
  ...rest
}: {
  href: string;
  children: React.ReactNode;
} & Record<string, unknown>) {
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}

const logo = {
  logoUrl: null,
  ecosystemLogoUrlLight: null,
  ecosystemLogoUrlDark: null,
};

export function homeSpace(overrides: Partial<MemberHomeSpace> = {}) {
  return {
    id: 501,
    slug: 'hypha-platform',
    title: 'Hypha Platform',
    logo,
    web3SpaceId: 7,
    lastActivityAt: '2026-11-15T16:08:00.000Z',
    viewerInteractedAt: null,
    ...overrides,
  } satisfies MemberHomeSpace;
}

export function homeProposal(overrides: Partial<MemberHomeProposal> = {}) {
  return {
    id: 701,
    slug: 'seasonal-rewards',
    title: 'Open a seasonal contributor rewards window',
    label: 'Contribution',
    web3ProposalId: 88,
    endsAt: '2026-11-17T00:35:00.000Z',
    spaceSlug: 'hypha-tokenomics',
    spaceTitle: 'Hypha Tokenomics',
    spaceLogo: logo,
    ...overrides,
  } satisfies MemberHomeProposal;
}

export function homeCall(overrides: Partial<MemberHomeCall> = {}) {
  return {
    id: '901',
    itemId: 901,
    title: 'Build Council',
    description: 'Weekly build sync',
    type: 'call',
    startsAt: '2026-11-15T16:00:00.000Z',
    endsAt: '2026-11-15T17:00:00.000Z',
    allDay: false,
    timezone: null,
    location: null,
    meetingUrl: null,
    matrixAutoLink: true,
    spaceSlug: 'hypha-platform',
    spaceTitle: 'Hypha Platform',
    spaceLogo: logo,
    ...overrides,
  } satisfies MemberHomeCall;
}

export function homeSignal(overrides: Partial<MemberHomeSignal> = {}) {
  return {
    id: 301,
    slug: 'office-hours',
    roomId: null,
    title: 'Open office hours for space stewards',
    description: 'A weekly open hour.',
    type: 'Opportunity',
    messages: 2,
    archived: false,
    createdAt: '2026-11-15T13:20:00.000Z',
    dueAt: null,
    web3SpaceId: 7,
    upvotes: {
      totalVotingPower: '0',
      upvoteCount: 0,
      downvoteCount: 0,
      upVotingPower: '0',
      downVotingPower: '0',
      netVoteCount: 0,
      tokenDecimals: 0,
      voters: [],
      myUpvote: null,
    },
    spaceSlug: 'hypha',
    spaceTitle: 'Hypha',
    spaceLogo: logo,
    ...overrides,
  } satisfies MemberHomeSignal;
}

export function homeQuest(overrides: Partial<MemberHomeQuest> = {}) {
  return {
    id: 401,
    slug: 'waiting-feed',
    name: 'Ship the waiting-on-you home feed',
    status: 'active',
    role: 'lead',
    targetDate: '2026-11-28',
    milestones: [
      { status: 'done', dueDate: '2026-11-01' },
      { status: 'in_progress', dueDate: '2026-11-17' },
      { status: 'not_started', dueDate: null },
    ],
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-10T10:00:00.000Z',
    spaceSlug: 'hypha-platform',
    spaceTitle: 'Hypha Platform',
    spaceLogo: logo,
    ...overrides,
  } satisfies MemberHomeQuest;
}

export function homeMilestone(overrides: Partial<MemberHomeMilestone> = {}) {
  return {
    id: 501,
    name: 'Draft the energy-sharing pilot',
    status: 'in_progress',
    dueDate: '2026-11-20',
    questSlug: 'solar-pilot',
    questName: 'Solar pilot',
    tasks: { total: 4, done: 1 },
    spaceSlug: 'hypha-energy',
    spaceTitle: 'Hypha Energy',
    spaceLogo: logo,
    ...overrides,
  } satisfies MemberHomeMilestone;
}

export function homeTask(overrides: Partial<MemberHomeTask> = {}) {
  return {
    id: 601,
    slug: 'meter-survey',
    title: 'Survey the meters',
    status: 'todo',
    milestoneName: 'Draft the energy-sharing pilot',
    milestoneDueDate: '2026-11-20',
    questSlug: 'solar-pilot',
    questName: 'Solar pilot',
    updatedAt: '2026-11-14T10:00:00.000Z',
    spaceSlug: 'hypha-energy',
    spaceTitle: 'Hypha Energy',
    spaceLogo: logo,
    ...overrides,
  } satisfies MemberHomeTask;
}

export function homeFeed(
  overrides: Partial<MemberHomeFeed> = {},
): MemberHomeFeed {
  return {
    person: { id: 11, slug: 'vlad', name: 'Vlad', nickname: null },
    spaces: [homeSpace()],
    proposals: [homeProposal()],
    calls: [homeCall()],
    signals: { total: 1, items: [homeSignal()] },
    quests: [homeQuest()],
    milestones: [],
    tasks: [],
    connections: [],
    chatSpaceSlug: 'hypha-energy',
    failed: [],
    ...overrides,
  };
}
