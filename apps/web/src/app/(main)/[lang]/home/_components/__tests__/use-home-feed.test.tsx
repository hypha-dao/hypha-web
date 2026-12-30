// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    isAuthenticated: true,
    isLoading: false,
    user: { id: 'did:privy:sentinel-member' },
  }),
}));
vi.mock('@hypha-platform/core/use-jwt', () => ({
  useJwt: () => ({ jwt: 'sentinel-token-987654321', isLoadingJwt: false }),
}));

import {
  markProposalVoted,
  readVotedProposalIds,
  useHomeCallsWindow,
  useHomeFeed,
  useHomeRecommendations,
} from '../use-home-feed';
import { homeFeed } from './home-test-utils';

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      {children}
    </SWRConfig>
  );
}

describe('voted proposals', () => {
  it('keeps each member’s votes apart in the same tab', () => {
    markProposalVoted('did:privy:member-a', 987_654_001);
    expect(readVotedProposalIds('did:privy:member-a').has(987_654_001)).toBe(
      true,
    );
    expect(readVotedProposalIds('did:privy:member-b').has(987_654_001)).toBe(
      false,
    );
    expect(readVotedProposalIds(null).size).toBe(0);
  });
});

describe('useHomeRecommendations', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("asks the API for spaces only, outside the viewer's own", async () => {
    const fetchMock = vi.fn(async () => Response.json({ spaces: [] }));
    vi.stubGlobal('fetch', fetchMock);
    renderHook(() => useHomeRecommendations({ enabled: true }), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const url = new URL(
      String((fetchMock.mock.calls[0] as unknown[])[0]),
      'http://localhost',
    );
    expect(url.pathname).toBe('/api/v1/people/me/home/recommendations');
    expect([...url.searchParams.keys()]).toEqual(['spaces']);
    expect(url.searchParams.get('spaces')).toBe('3');
  });
});

describe('useHomeCallsWindow', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('moves the window forward when the local day rolls over', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(2026, 10, 15, 23, 59, 30));
    const { result } = renderHook(() => useHomeCallsWindow());
    expect(result.current.from).toEqual(new Date(2026, 10, 15, 0, 0, 0));
    expect(result.current.to).toEqual(new Date(2026, 10, 22, 0, 0, 0));

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current.from).toEqual(new Date(2026, 10, 16, 0, 0, 0));
    expect(result.current.to).toEqual(new Date(2026, 10, 23, 0, 0, 0));
  });
});

describe('useHomeFeed saveLayout', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const custom = {
    order: [
      'my-adventures',
      'waiting-on-you',
      'relevant-signals',
      'calls',
      'across-the-platform',
    ],
    hidden: ['relevant-signals'],
    rail: ['waiting-on-you'],
    hiddenMobile: [],
  } as const;

  type Call = [string, RequestInit | undefined];

  function stubFetch(patch: () => Promise<Response>) {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
      init?.method === 'PATCH' ? patch() : Response.json(homeFeed()),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('sends the layout to the layout route and puts the saved one in the feed', async () => {
    const fetchMock = stubFetch(async () =>
      Response.json({ layout: custom, saved: true }),
    );
    const { result } = renderHook(() => useHomeFeed(), { wrapper });
    await waitFor(() => expect(result.current.feed).toBeTruthy());
    expect(result.current.feed?.homeLayout).toBeUndefined();

    await act(async () => {
      await result.current.saveLayout({
        order: [...custom.order],
        hidden: [...custom.hidden],
        rail: [...custom.rail],
        hiddenMobile: [],
      });
    });

    const patch = (fetchMock.mock.calls as unknown as Call[]).find(
      ([, init]) => init?.method === 'PATCH',
    )!;
    expect(patch[0]).toBe('/api/v1/people/me/home/layout');
    expect((patch[1]?.headers as Record<string, string>).Authorization).toBe(
      'Bearer sentinel-token-987654321',
    );
    expect(JSON.parse(String(patch[1]?.body))).toEqual({ layout: custom });
    expect(result.current.feed?.homeLayout).toEqual(custom);
    // The feed is not read again: the saved layout is already in it.
    expect(
      (fetchMock.mock.calls as unknown as Call[]).filter(
        ([, init]) => init?.method !== 'PATCH',
      ),
    ).toHaveLength(1);
  });

  it('sends null for the default layout', async () => {
    const fetchMock = stubFetch(async () =>
      Response.json({ layout: null, saved: true }),
    );
    const { result } = renderHook(() => useHomeFeed(), { wrapper });
    await waitFor(() => expect(result.current.feed).toBeTruthy());
    await act(async () => {
      await result.current.saveLayout(null);
    });
    const patch = (fetchMock.mock.calls as unknown as Call[]).find(
      ([, init]) => init?.method === 'PATCH',
    )!;
    expect(JSON.parse(String(patch[1]?.body))).toEqual({ layout: null });
    expect(result.current.feed?.homeLayout).toBeNull();
  });

  it('shows the new layout at once and goes back when the save fails', async () => {
    let release: (response: Response) => void = () => undefined;
    stubFetch(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );
    const { result } = renderHook(() => useHomeFeed(), { wrapper });
    await waitFor(() => expect(result.current.feed).toBeTruthy());

    let saving: Promise<void> = Promise.resolve();
    let failure: unknown = null;
    act(() => {
      saving = result.current
        .saveLayout({
          order: [...custom.order],
          hidden: [...custom.hidden],
          rail: [...custom.rail],
          hiddenMobile: [],
        })
        .catch((error: unknown) => {
          failure = error;
        });
    });
    await waitFor(() =>
      expect(result.current.feed?.homeLayout).toEqual(custom),
    );

    await act(async () => {
      release(new Response('nope', { status: 500 }));
      await saving;
    });
    expect(failure).toBeInstanceOf(Error);
    expect(result.current.feed?.homeLayout).toBeUndefined();
    // The rest of the feed is untouched by the failed save.
    expect(result.current.feed?.proposals).toHaveLength(1);
  });
});
