// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The background prefetch of the screens the nav opens waits for the browser
 * to be idle, and for the nav prefetch gate: on a proposal opened by its own
 * URL that gate stays closed until the proposal has loaded.
 */

const state = vi.hoisted(() => ({
  gateOpen: true,
  spaceSlug: 'sandbox-987654321' as string | null,
  prefetch: vi.fn(),
}));

vi.mock('next/navigation', () => {
  const router = { prefetch: state.prefetch };
  return { useRouter: () => router };
});
vi.mock('swr', () => ({ mutate: async () => undefined }));
vi.mock('@hypha-platform/authentication', () => {
  const auth = { isLoading: false, getAccessToken: async () => null };
  return { useAuthentication: () => auth };
});
vi.mock('@hypha-platform/epics/app-nav', () => ({
  lastVisitedSpaceSlug: () => state.spaceSlug,
}));
vi.mock('@hypha-platform/epics/energy-gate', () => ({
  useNavPrefetchGate: () => state.gateOpen,
}));

import { PrefetchMainTabs } from '../prefetch-main-tabs';

const IDLE_FALLBACK_MS = 400;

async function passIdle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(IDLE_FALLBACK_MS);
  });
}

describe('PrefetchMainTabs', () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    void input;
    return { ok: false } as Response;
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    state.gateOpen = true;
    state.spaceSlug = 'sandbox-987654321';
    state.prefetch.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('prefetches nothing before the browser is idle', () => {
    render(<PrefetchMainTabs locale="en" />);
    expect(state.prefetch).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('prefetches the main tabs and the last space once idle', async () => {
    render(<PrefetchMainTabs locale="en" />);
    await passIdle();

    expect(state.prefetch.mock.calls.map((call) => call[0])).toEqual([
      '/en/home',
      '/en/messages',
      '/en/my-wallet',
      '/en/network',
      '/en/dho/sandbox-987654321',
      '/en/dho/sandbox-987654321/wallet',
      '/en/dho/sandbox-987654321/energy',
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      '/api/v1/spaces/sandbox-987654321/energy',
    );
  });

  it('waits while the nav prefetch gate is closed, then starts', async () => {
    state.gateOpen = false;
    const view = render(<PrefetchMainTabs locale="en" />);
    await passIdle();

    expect(state.prefetch).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();

    state.gateOpen = true;
    await act(async () => {
      view.rerender(<PrefetchMainTabs locale="en" />);
    });

    expect(state.prefetch).toHaveBeenCalledTimes(7);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
