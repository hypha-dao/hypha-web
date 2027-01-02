// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  PROPOSAL_WATCH_WINDOW_MS,
  beginProposalAction,
  isProposalActionActive,
  resetProposalActionActivity,
  useProposalActionActive,
} from '../proposal-action-activity';

const PROPOSAL = 987_654_321;
const OTHER_PROPOSAL = 123_456_789;

describe('proposal action activity', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    resetProposalActionActivity();
  });
  afterEach(() => {
    cleanup();
    resetProposalActionActivity();
    vi.useRealTimers();
  });

  it('is inactive for a proposal nobody acted on', () => {
    expect(isProposalActionActive(PROPOSAL)).toBe(false);
    expect(isProposalActionActive(null)).toBe(false);
    expect(isProposalActionActive(undefined)).toBe(false);
  });

  it('is active while an action is in flight, however long it takes', () => {
    beginProposalAction(PROPOSAL);
    vi.advanceTimersByTime(PROPOSAL_WATCH_WINDOW_MS * 10);
    expect(isProposalActionActive(PROPOSAL)).toBe(true);
  });

  it('stays active for the window after the action settles, then stops', () => {
    const end = beginProposalAction(PROPOSAL);
    end();
    expect(isProposalActionActive(PROPOSAL)).toBe(true);
    vi.advanceTimersByTime(PROPOSAL_WATCH_WINDOW_MS - 1);
    expect(isProposalActionActive(PROPOSAL)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(isProposalActionActive(PROPOSAL)).toBe(false);
  });

  it('does not activate another proposal', () => {
    beginProposalAction(PROPOSAL);
    expect(isProposalActionActive(OTHER_PROPOSAL)).toBe(false);
  });

  it('keeps running while a second action is still in flight', () => {
    const endFirst = beginProposalAction(PROPOSAL);
    beginProposalAction(PROPOSAL);
    endFirst();
    vi.advanceTimersByTime(PROPOSAL_WATCH_WINDOW_MS * 2);
    expect(isProposalActionActive(PROPOSAL)).toBe(true);
  });

  it('restarts the window when a later action settles', () => {
    beginProposalAction(PROPOSAL)();
    vi.advanceTimersByTime(PROPOSAL_WATCH_WINDOW_MS - 10);
    beginProposalAction(PROPOSAL)();
    vi.advanceTimersByTime(PROPOSAL_WATCH_WINDOW_MS - 10);
    expect(isProposalActionActive(PROPOSAL)).toBe(true);
    vi.advanceTimersByTime(10);
    expect(isProposalActionActive(PROPOSAL)).toBe(false);
  });

  it('counts an action once even when its end is called twice', () => {
    const endFirst = beginProposalAction(PROPOSAL);
    beginProposalAction(PROPOSAL);
    endFirst();
    endFirst();
    vi.advanceTimersByTime(PROPOSAL_WATCH_WINDOW_MS);
    expect(isProposalActionActive(PROPOSAL)).toBe(true);
  });

  it('ignores an action without a proposal id', () => {
    const end = beginProposalAction(null);
    expect(() => end()).not.toThrow();
    expect(isProposalActionActive(null)).toBe(false);
  });

  it('re-renders subscribers on start, and again when the window closes', () => {
    const { result } = renderHook(() => useProposalActionActive(PROPOSAL));
    expect(result.current).toBe(false);

    let end: () => void = () => undefined;
    act(() => {
      end = beginProposalAction(PROPOSAL);
    });
    expect(result.current).toBe(true);

    act(() => end());
    expect(result.current).toBe(true);

    act(() => {
      vi.advanceTimersByTime(PROPOSAL_WATCH_WINDOW_MS);
    });
    expect(result.current).toBe(false);
  });
});
