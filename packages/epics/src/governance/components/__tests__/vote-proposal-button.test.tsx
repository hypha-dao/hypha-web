// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A card's button reads the proposal from the chain only while that read can
 * change what it shows: on a proposal still on vote. What every card shows is
 * the same as when all of them read it.
 */

const PROPOSAL = 987_654_321;

const state = vi.hoisted(() => ({
  asked: [] as (number | null | undefined)[],
  myVote: null as 'yes' | 'no' | null,
  /** What the chain says when it is read. */
  details: undefined as
    | { expired: boolean; executed: boolean; endTime: string }
    | undefined,
}));

vi.mock('@hypha-platform/core/client', () => ({
  useMyVote: () => ({ myVote: state.myVote }),
  useIsDelegate: () => ({ isDelegate: false }),
  useProposalDetailsWeb3Rpc: ({
    proposalId,
  }: {
    proposalId: number | null | undefined;
  }) => {
    state.asked.push(proposalId);
    return { proposalDetails: proposalId == null ? undefined : state.details };
  },
}));
vi.mock('../../../spaces', () => ({
  useSpaceMember: () => ({ isMember: true }),
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('@hypha-platform/ui', () => ({
  Button: ({
    children,
    disabled,
  }: {
    children: React.ReactNode;
    disabled?: boolean;
  }) => <button disabled={disabled}>{children}</button>,
}));
vi.mock('@hypha-platform/ui-utils', () => ({
  cn: (...parts: unknown[]) => parts.filter(Boolean).join(' '),
}));

import { VoteProposalButton } from '../vote-proposal-button';

const show = (proposalStatus?: 'accepted' | 'rejected' | 'onVoting') =>
  render(
    <VoteProposalButton
      documentSlug="ratify-compass"
      web3ProposalId={PROPOSAL}
      web3SpaceId={42}
      proposalStatus={proposalStatus as never}
    />,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-01T10:00:00Z'));
  state.asked = [];
  state.myVote = null;
  state.details = undefined;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('VoteProposalButton', () => {
  it.each(['accepted', 'rejected'] as const)(
    'does not read the chain for an %s proposal, and shows what it showed',
    (status) => {
      // Ended, not executed, not expired: what would offer "confirm decision"
      // on a proposal on vote. A settled card never offered it.
      state.details = {
        expired: false,
        executed: false,
        endTime: '2026-02-01T10:00:00Z',
      };
      show(status);
      expect(state.asked.every((id) => id == null)).toBe(true);
      const button = screen.getByRole('button');
      expect(button.textContent).toBe('noVote');
      expect(button).toHaveProperty('disabled', true);

      cleanup();
      state.myVote = 'yes';
      show(status);
      expect(screen.getByRole('button').textContent).toBe('youVotedYes');
      expect(state.asked.every((id) => id == null)).toBe(true);
    },
  );

  it('reads it for a proposal on vote, and offers to confirm once voting has ended', () => {
    state.details = {
      expired: false,
      executed: false,
      endTime: '2026-02-01T10:00:00Z',
    };
    show('onVoting');
    expect(state.asked).toContain(PROPOSAL);
    expect(screen.getByRole('button').textContent).toBe('confirmDecision');
  });

  it('reads it while the status is not known yet, as before', () => {
    show(undefined);
    expect(state.asked).toContain(PROPOSAL);
    expect(screen.getByRole('button').textContent).toBe('voteNow');
  });
});
