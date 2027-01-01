// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  holdDetailScreenSettled,
  isProposalDetailPath,
  resetDetailScreenSettledForTests,
} from '../detail-screen-settled';
import { holdEnergySevenDaySettled } from '../energy-seven-day-settled';
import { useNavPrefetchGate } from '../use-after-idle';

const route = vi.hoisted(() => ({ pathname: '/en/home' }));

vi.mock('next/navigation', () => ({
  usePathname: () => route.pathname,
}));

const PROPOSAL = '/en/dho/sandbox/agreements/proposal/ratify-987654321';
const OTHER_PROPOSAL = '/en/dho/sandbox/agreements/proposal/other-123456789';
const SETTLE_LIMIT_MS = 8_000;

describe('isProposalDetailPath', () => {
  it('matches a proposal opened over the agreements list', () => {
    expect(isProposalDetailPath(PROPOSAL)).toBe(true);
    expect(isProposalDetailPath(`${PROPOSAL}/`)).toBe(true);
    expect(
      isProposalDetailPath(
        '/en/dho/sandbox/agreements/proposal/ratify-compass%3A-mission-88057f30',
      ),
    ).toBe(true);
  });

  it('does not match the list, other screens or the voters sub-screen', () => {
    expect(isProposalDetailPath(null)).toBe(false);
    expect(isProposalDetailPath('/en/home')).toBe(false);
    expect(isProposalDetailPath('/en/dho/sandbox/agreements')).toBe(false);
    expect(isProposalDetailPath('/en/dho/sandbox/agreements/proposal')).toBe(
      false,
    );
    expect(isProposalDetailPath(`${PROPOSAL}/voters`)).toBe(false);
    expect(isProposalDetailPath('/en/dho/sandbox/energy')).toBe(false);
  });
});

describe('useNavPrefetchGate', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetDetailScreenSettledForTests();
    route.pathname = '/en/home';
  });

  afterEach(() => {
    cleanup();
    resetDetailScreenSettledForTests();
    vi.useRealTimers();
  });

  it('is open on a screen that is not a proposal', () => {
    route.pathname = '/en/dho/sandbox/agreements';
    const { result } = renderHook(() => useNavPrefetchGate());
    expect(result.current).toBe(true);
  });

  it('waits on a proposal until the proposal reports it has loaded', () => {
    route.pathname = PROPOSAL;
    const { result } = renderHook(() => useNavPrefetchGate());
    expect(result.current).toBe(false);

    let release: () => void = () => undefined;
    act(() => {
      release = holdDetailScreenSettled();
    });
    expect(result.current).toBe(true);

    act(() => {
      release();
    });
    expect(result.current).toBe(false);
  });

  it('opens after the limit when the proposal never reports in', async () => {
    route.pathname = PROPOSAL;
    const { result } = renderHook(() => useNavPrefetchGate());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SETTLE_LIMIT_MS - 1);
    });
    expect(result.current).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current).toBe(true);
  });

  it('waits again on the next proposal after the limit passed on one', async () => {
    route.pathname = PROPOSAL;
    const { result, rerender } = renderHook(() => useNavPrefetchGate());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SETTLE_LIMIT_MS);
    });
    expect(result.current).toBe(true);

    route.pathname = OTHER_PROPOSAL;
    rerender();
    expect(result.current).toBe(false);
  });

  it('waits again when the person returns to a proposal whose limit had passed', async () => {
    route.pathname = PROPOSAL;
    const { result, rerender } = renderHook(() => useNavPrefetchGate());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SETTLE_LIMIT_MS);
    });
    expect(result.current).toBe(true);

    route.pathname = '/en/dho/sandbox/agreements';
    rerender();
    expect(result.current).toBe(true);

    // Back on the same proposal, still not loaded: a new visit, a new limit.
    route.pathname = PROPOSAL;
    rerender();
    expect(result.current).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SETTLE_LIMIT_MS - 1);
    });
    expect(result.current).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current).toBe(true);
  });

  it('opens on the return visit as soon as the proposal reports in', async () => {
    route.pathname = PROPOSAL;
    const { result, rerender } = renderHook(() => useNavPrefetchGate());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SETTLE_LIMIT_MS);
    });
    route.pathname = '/en/dho/sandbox/agreements';
    rerender();
    route.pathname = PROPOSAL;
    rerender();
    expect(result.current).toBe(false);

    act(() => {
      holdDetailScreenSettled();
    });
    expect(result.current).toBe(true);
  });

  it('opens when the person leaves the proposal', () => {
    route.pathname = PROPOSAL;
    const { result, rerender } = renderHook(() => useNavPrefetchGate());
    expect(result.current).toBe(false);

    route.pathname = '/en/dho/sandbox/agreements';
    rerender();
    expect(result.current).toBe(true);
  });

  it('still waits on the energy screen until its telemetry has settled', () => {
    route.pathname = '/en/dho/sandbox/energy';
    const { result } = renderHook(() => useNavPrefetchGate());
    expect(result.current).toBe(false);

    let release: () => void = () => undefined;
    act(() => {
      release = holdEnergySevenDaySettled();
    });
    expect(result.current).toBe(true);
    act(() => {
      release();
    });
  });
});
