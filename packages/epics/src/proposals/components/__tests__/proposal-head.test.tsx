// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProposalHead } from '../proposal-head';

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'sandbox' }),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) =>
    ((
      {
        'labels.quest': 'Quest',
        'status.onVoting': 'On Voting',
        createdOn: 'Created on {date}',
      } as Record<string, string>
    )[key] ?? key),
  useFormatter: () => ({
    dateTime: () => 'December 20, 2026 at 04:04:57 PM',
  }),
}));

vi.mock('@hypha-platform/core/client', async () => {
  const actual = await vi.importActual<
    typeof import('@hypha-platform/core/client')
  >('@hypha-platform/core/client');
  return {
    ...actual,
    useSpaceBySlug: () => ({ space: { web3SpaceId: 1 } }),
    useIsDelegate: () => ({ isDelegate: false }),
  };
});

vi.mock('../../../people/components/person-avatar', () => ({
  PersonAvatar: () => <div data-testid="proposal-head-avatar" />,
}));

afterEach(cleanup);

const LONG_QUEST_TITLE = 'Ponta do Sol demo community works well on live Hypha';

describe('ProposalHead title', () => {
  it('renders a Quest title longer than 50 characters and lets it wrap', () => {
    expect(LONG_QUEST_TITLE.length).toBeGreaterThan(50);

    render(
      <ProposalHead
        creator={{ name: 'Vlad', surname: 'Hramtsov' }}
        title={LONG_QUEST_TITLE}
        label="Quest"
        proposalStatus="onVoting"
        createDate={new Date('2026-12-20T16:04:57.000Z')}
      />,
    );

    const heading = screen.getByText(LONG_QUEST_TITLE);
    expect(heading.textContent).toBe(LONG_QUEST_TITLE);
    expect(heading.className).toContain('whitespace-normal');
    expect(heading.className).toContain('break-words');
    expect(heading.className).not.toContain('text-nowrap');
    expect(heading.className).not.toContain('text-ellipsis');
    expect(screen.getByText('Quest')).toBeTruthy();
    expect(screen.getByText('On Voting')).toBeTruthy();
  });
});
