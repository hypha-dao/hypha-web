// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearJoinInviteDismissed,
  persistJoinInviteDismissed,
  readJoinInviteDismissed,
  useCallJoinInvitation,
} from '../use-call-join-invitation';

describe('use-call-join-invitation (CSH-DISCOVER-1)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    sessionStorage.clear();
  });

  it('opens once per join-opportunity episode', () => {
    const { result, rerender } = renderHook(
      ({ showJoinOpportunity }) =>
        useCallJoinInvitation({
          roomId: '!room:matrix.org',
          showJoinOpportunity,
        }),
      { initialProps: { showJoinOpportunity: false } },
    );

    expect(result.current.open).toBe(false);
    rerender({ showJoinOpportunity: true });
    expect(result.current.open).toBe(true);

    act(() => {
      result.current.dismiss();
    });
    expect(result.current.open).toBe(false);
    expect(readJoinInviteDismissed('!room:matrix.org')).toBe(true);

    rerender({ showJoinOpportunity: true });
    expect(result.current.open).toBe(false);
  });

  it('opens again on a new join-opportunity episode after dismissal', () => {
    const { result, rerender } = renderHook(
      ({ showJoinOpportunity }) =>
        useCallJoinInvitation({
          roomId: '!room:matrix.org',
          showJoinOpportunity,
        }),
      { initialProps: { showJoinOpportunity: true } },
    );

    expect(result.current.open).toBe(true);
    act(() => {
      result.current.dismiss();
    });
    expect(result.current.open).toBe(false);

    rerender({ showJoinOpportunity: false });
    vi.advanceTimersByTime(30_000);
    rerender({ showJoinOpportunity: true });
    expect(result.current.open).toBe(true);
  });

  it('stays dismissed when the same call is back within 30 s, each time (#3043)', () => {
    const { result, rerender } = renderHook(
      ({ showJoinOpportunity }) =>
        useCallJoinInvitation({
          roomId: '!room:matrix.org',
          showJoinOpportunity,
        }),
      { initialProps: { showJoinOpportunity: true } },
    );
    act(() => result.current.dismiss());

    for (let reload = 0; reload < 2; reload += 1) {
      rerender({ showJoinOpportunity: false });
      vi.advanceTimersByTime(29_999);
      rerender({ showJoinOpportunity: true });
      expect(result.current.open).toBe(false);
      /** Long up again: the dismissal holds for as long as the call does. */
      vi.advanceTimersByTime(120_000);
      expect(readJoinInviteDismissed('!room:matrix.org')).toBe(true);
    }
  });

  it('clears dismissal 30 s after the join opportunity ends', () => {
    persistJoinInviteDismissed('!room:matrix.org');
    expect(readJoinInviteDismissed('!room:matrix.org')).toBe(true);

    const { rerender } = renderHook(
      ({ showJoinOpportunity }) =>
        useCallJoinInvitation({
          roomId: '!room:matrix.org',
          showJoinOpportunity,
        }),
      { initialProps: { showJoinOpportunity: true } },
    );

    rerender({ showJoinOpportunity: false });
    expect(readJoinInviteDismissed('!room:matrix.org')).toBe(true);
    vi.advanceTimersByTime(30_000);
    expect(readJoinInviteDismissed('!room:matrix.org')).toBe(false);
    clearJoinInviteDismissed('!room:matrix.org');
  });
});
