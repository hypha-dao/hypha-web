// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QuestRecord } from '@hypha-platform/core/client';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
  useFormatter: () => ({
    relativeTime: () => '2 days ago',
  }),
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

vi.mock('@hypha-platform/core/client', () => ({
  useMe: () => ({ person: { id: 1 } }),
  questHealthDisplay: () => ({
    notStarted: false,
    state: 'on_track',
    label: 'On track',
    marker: 80,
    summary: null,
  }),
}));

vi.mock('@hypha-platform/epics', () => ({
  PersonAvatar: (props: {
    shape?: string;
    className?: string;
    avatarSrc?: string;
  }) => (
    <img
      data-testid="quest-lead-avatar"
      data-shape={props.shape}
      className={props.className}
      src={props.avatarSrc}
      alt=""
    />
  ),
  SPACE_SECTION_NAV_ICONS: {
    quests: (props: { className?: string }) => (
      <svg data-testid="quests-icon" className={props.className} />
    ),
  },
  useSpaceQuests: () => ({
    overview: { quests: [activeQuest] },
    isLoading: false,
    error: null,
  }),
}));

vi.mock('@web/hooks/use-members', () => ({
  useMembers: () => ({
    persons: { data: [{ id: 1 }] },
    isLoading: false,
  }),
}));

import { OverviewQuestsWidget } from '../overview-quests-widget';

const activeQuest = {
  id: 1,
  uid: 'quest_01h455vb4pex5vsknk084sn02q',
  spaceId: 1,
  spaceSlug: 'demo',
  spaceTitle: 'Demo',
  slug: 'ship-checklist',
  name: 'Ship the checklist',
  goal: 'Ship it',
  scopeIn: [],
  scopeOut: [],
  scopeInMarkdown: '',
  scopeOutMarkdown: '',
  successCriteria: '',
  rewards: [],
  status: 'active',
  targetDate: null,
  leadPersonId: 1,
  leadName: 'Ada Lovelace',
  leadAvatarUrl: null,
  creatorPersonId: 1,
  origin: { kind: 'app', clientLabel: null },
  proposalDocumentId: null,
  proposalSlug: null,
  proposalWeb3Id: null,
  proposalStatus: null,
  acceptedAt: null,
  chatRoomId: null,
  health: {
    state: 'on_track',
    marker: 80,
    summary: '',
    updatesThisWeek: 0,
    lastUpdateAt: null,
    generatedAt: null,
    daysToTarget: 12,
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
} satisfies QuestRecord;

afterEach(cleanup);

describe('OverviewQuestsWidget', () => {
  it('omits the Active status tag on overview quest cards', () => {
    render(<OverviewQuestsWidget spaceSlug="demo" home="/en/dho/demo" />);
    expect(screen.getByText('Ship the checklist')).toBeTruthy();
    expect(screen.getByText('On track')).toBeTruthy();
    expect(screen.queryByText('questsActive')).toBeNull();
    expect(screen.queryByText('Active')).toBeNull();
  });

  it('renders the lead portrait as a round avatar', () => {
    render(<OverviewQuestsWidget spaceSlug="demo" home="/en/dho/demo" />);
    const avatar = screen.getByTestId('quest-lead-avatar');
    expect(avatar.getAttribute('data-shape')).toBe('circle');
    expect(avatar.className).toMatch(/\brounded-full\b/);
    expect(avatar.className).not.toMatch(/\brounded-none\b/);
  });
});
