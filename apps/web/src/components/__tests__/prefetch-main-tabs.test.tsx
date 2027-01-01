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

async function setGate(
  view: ReturnType<typeof render>,
  open: boolean,
  locale = 'en',
) {
  state.gateOpen = open;
  await act(async () => {
    view.rerender(<PrefetchMainTabs locale={locale} />);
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

    await setGate(view, true);

    expect(state.prefetch).toHaveBeenCalledTimes(7);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // The component lives in the root layout, and the gate closes and opens
  // again every time a proposal is opened.
  it('does not warm the same locale and space again when the gate reopens', async () => {
    const view = render(<PrefetchMainTabs locale="en" />);
    await passIdle();
    expect(state.prefetch).toHaveBeenCalledTimes(7);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    for (let visit = 0; visit < 3; visit += 1) {
      await setGate(view, false);
      await setGate(view, true);
    }

    expect(state.prefetch).toHaveBeenCalledTimes(7);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('warms another space when the gate reopens on one', async () => {
    const view = render(<PrefetchMainTabs locale="en" />);
    await passIdle();
    state.prefetch.mockClear();
    fetchMock.mockClear();

    await setGate(view, false);
    state.spaceSlug = 'other-123456789';
    await setGate(view, true);

    expect(state.prefetch.mock.calls.map((call) => call[0])).toEqual([
      '/en/home',
      '/en/messages',
      '/en/my-wallet',
      '/en/network',
      '/en/dho/other-123456789',
      '/en/dho/other-123456789/wallet',
      '/en/dho/other-123456789/energy',
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      '/api/v1/spaces/other-123456789/energy',
    );
  });

  it('prefetches the screens of another locale, without a second energy read', async () => {
    const view = render(<PrefetchMainTabs locale="en" />);
    await passIdle();
    state.prefetch.mockClear();
    fetchMock.mockClear();

    await act(async () => {
      view.rerender(<PrefetchMainTabs locale="de" />);
    });

    expect(state.prefetch.mock.calls.map((call) => call[0])).toContain(
      '/de/dho/sandbox-987654321/energy',
    );
    expect(state.prefetch).toHaveBeenCalledTimes(7);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('starts the energy read again when the gate closed before the server answered', async () => {
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    );
    const view = render(<PrefetchMainTabs locale="en" />);
    await passIdle();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Closed while the first read is still on its way: it was not done.
    await setGate(view, false);
    await act(async () => {
      answer({ ok: false } as Response);
    });
    await setGate(view, true);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(state.prefetch).toHaveBeenCalledTimes(7);
  });
});
