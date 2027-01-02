// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  /** `enabled` as passed to useProposalEvents on each render. */
  enabled: [] as (boolean | undefined)[],
  voting: {
    handleAccept: vi.fn(),
    handleReject: vi.fn(),
    handleCheckProposalExpiration: vi.fn(),
    isVoting: false,
    isCheckingExpiration: false,
  },
}));

vi.mock('../useProposalVoting', () => ({
  useProposalVoting: () => state.voting,
}));
vi.mock('../useProposalEvents', () => ({
  useProposalEvents: (args: { enabled?: boolean }) => {
    state.enabled.push(args.enabled);
    return { isDeletingToken: false, isUpdatingToken: false };
  },
}));
vi.mock('@hypha-platform/core/client', () => ({
  useJoinSpaceProposalHandler: () => ({
    handleJoinSpaceExecutedProposal: vi.fn(),
  }),
}));

import { useVote } from '../useVote';
import {
  PROPOSAL_WATCH_WINDOW_MS,
  beginProposalAction,
  resetProposalActionActivity,
} from '../proposal-action-activity';

const PROPOSAL = 987_654_321;
const OTHER_PROPOSAL = 123_456_789;
const watching = () => state.enabled[state.enabled.length - 1];

describe('useVote: when the chain watchers run', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    resetProposalActionActivity();
    state.enabled = [];
  });
  afterEach(() => {
    cleanup();
    resetProposalActionActivity();
    vi.useRealTimers();
  });

  it('keeps them off for someone who only reads the proposal', () => {
    renderHook(() => useVote({ proposalId: PROPOSAL, authToken: 'token' }));
    act(() => {
      vi.advanceTimersByTime(PROPOSAL_WATCH_WINDOW_MS * 5);
    });
    expect(state.enabled.length).toBeGreaterThan(0);
    expect(state.enabled.every((enabled) => enabled === false)).toBe(true);
  });

  it('turns them on when an action on this proposal starts, and off after the window', () => {
    renderHook(() => useVote({ proposalId: PROPOSAL, authToken: 'token' }));
    let end: () => void = () => undefined;
    act(() => {
      end = beginProposalAction(PROPOSAL);
    });
    expect(watching()).toBe(true);

    act(() => end());
    act(() => {
      vi.advanceTimersByTime(PROPOSAL_WATCH_WINDOW_MS - 1);
    });
    expect(watching()).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(watching()).toBe(false);
  });

  it('keeps them off when the action is on another proposal', () => {
    renderHook(() => useVote({ proposalId: PROPOSAL, authToken: 'token' }));
    act(() => {
      beginProposalAction(OTHER_PROPOSAL);
    });
    expect(watching()).toBe(false);
  });
});
