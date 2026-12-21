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
  useHomeRecommendations,
} from '../use-home-feed';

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

  it('asks the API to include member spaces when the caller wants them', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ spaces: [], quests: [] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderHook(
      () =>
        useHomeRecommendations({
          enabled: true,
          spaces: 0,
          quests: 24,
          includeMemberSpaces: true,
        }),
      { wrapper },
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const url = new URL(
      String((fetchMock.mock.calls[0] as unknown[])[0]),
      'http://localhost',
    );
    expect(url.pathname).toBe('/api/v1/people/me/home/recommendations');
    expect(url.searchParams.get('include')).toBe('member-spaces');
    expect(url.searchParams.get('quests')).toBe('24');
  });

  it('leaves member spaces out by default', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ spaces: [], quests: [] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderHook(() => useHomeRecommendations({ enabled: true }), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const url = new URL(
      String((fetchMock.mock.calls[0] as unknown[])[0]),
      'http://localhost',
    );
    expect(url.searchParams.has('include')).toBe(false);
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
