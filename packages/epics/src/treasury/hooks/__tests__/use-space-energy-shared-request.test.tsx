// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig, unstable_serialize, type Cache } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `useSpaceEnergy` and the warm-up in `PrefetchMainTabs` read one URL into
 * one entry. When the screen opens while the warm-up is on its way, the hook
 * takes that answer instead of sending the request a second time.
 */

const auth = vi.hoisted(() => ({
  isLoading: false,
  token: 'token-of-member' as string | null,
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    isLoading: auth.isLoading,
    getAccessToken: async () => auth.token,
  }),
}));

import { forgetSharedGets, sharedGet } from '@hypha-platform/core/shared-get';
import { spaceEnergyKey } from '@hypha-platform/core/swr-keys';
import { useSpaceEnergy } from '../use-space-energy';

const ENERGY = '/api/v1/spaces/garden/energy';

type Pending = {
  init?: RequestInit;
  resolve: (response: Response) => void;
};

let pending: Pending[];
const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>();
let cache: Cache;

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig
    value={{
      provider: () => cache as never,
      dedupingInterval: 0,
      // No poll during a test.
      refreshInterval: 0,
    }}
  >
    {children}
  </SWRConfig>
);

/** What the warm-up sends: the same URL and headers as the hook. */
const warmUp = (token: string | null) =>
  sharedGet(ENERGY, {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });

const tokenOf = (request: Pending) =>
  (request.init?.headers as Record<string, string>).Authorization;

beforeEach(() => {
  auth.isLoading = false;
  auth.token = 'token-of-member';
  pending = [];
  cache = new Map() as unknown as Cache;
  fetchMock.mockReset();
  fetchMock.mockImplementation(
    (_url, init) =>
      new Promise<Response>((resolve) => {
        pending.push({ init, resolve });
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  forgetSharedGets(() => true);
  vi.unstubAllGlobals();
});

describe('useSpaceEnergy', () => {
  it('reads the entry the warm-up writes', async () => {
    const { result } = renderHook(() => useSpaceEnergy('garden'), { wrapper });
    await waitFor(() => expect(pending).toHaveLength(1));
    expect(fetchMock.mock.calls[0]![0]).toBe(ENERGY);
    await act(async () => {
      pending[0]!.resolve(Response.json({ community: 'garden' }));
    });
    await waitFor(() =>
      expect(result.current.data).toEqual({ community: 'garden' }),
    );
    expect(
      cache.get(unstable_serialize(spaceEnergyKey('garden')))?.data,
    ).toEqual({ community: 'garden' });
  });

  it('takes the answer of a warm-up that is on its way: one request', async () => {
    const warming = warmUp('token-of-member');
    const { result } = renderHook(() => useSpaceEnergy('garden'), { wrapper });
    // Long enough for the hook to have asked, had it not shared.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.isLoading).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending[0]!.resolve(Response.json({ community: 'garden' }));
      await warming;
    });
    await waitFor(() =>
      expect(result.current.data).toEqual({ community: 'garden' }),
    );
    expect(result.current.error).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('asks for itself when the warm-up it joined failed: its error is not the screen’s', async () => {
    const warming = warmUp('token-of-member');
    const { result } = renderHook(() => useSpaceEnergy('garden'), { wrapper });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending[0]!.resolve(new Response('busy', { status: 503 }));
      await warming;
    });
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(result.current.error).toBeUndefined();
    await act(async () => {
      pending[1]!.resolve(Response.json({ community: 'garden' }));
    });
    await waitFor(() =>
      expect(result.current.data).toEqual({ community: 'garden' }),
    );
    expect(result.current.error).toBeUndefined();
  });

  it('reports its own failed request, with the message it always had', async () => {
    const { result } = renderHook(() => useSpaceEnergy('garden'), { wrapper });
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => {
      pending[0]!.resolve(new Response('busy', { status: 503 }));
    });
    await waitFor(() => expect(result.current.error).toBeDefined());
    expect((result.current.error as Error).message).toBe(
      'Failed to fetch space energy data: 503',
    );
    // Its own request: not asked a second time.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not take a request sent with another token, or with none', async () => {
    // A warm-up sent before the sign-in, still on its way.
    const warming = warmUp(null);
    renderHook(() => useSpaceEnergy('garden'), { wrapper });
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(pending.map(tokenOf)).toEqual([undefined, 'Bearer token-of-member']);
    await act(async () => {
      pending[0]!.resolve(Response.json({ error: 'x' }, { status: 401 }));
      pending[1]!.resolve(Response.json({ community: 'garden' }));
      await warming;
    });
  });

  it('a refresh asked by the screen is a request of its own', async () => {
    const { result } = renderHook(() => useSpaceEnergy('garden'), { wrapper });
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => {
      pending[0]!.resolve(Response.json({ round: 1 }));
    });
    await waitFor(() => expect(result.current.data).toEqual({ round: 1 }));

    // A request from before the change is still on its way.
    const stale = warmUp('token-of-member');
    expect(pending).toHaveLength(2);

    let refreshed: Promise<unknown>;
    act(() => {
      refreshed = result.current.refresh();
    });
    await waitFor(() => expect(pending).toHaveLength(3));
    await act(async () => {
      pending[1]!.resolve(Response.json({ round: 'before-the-change' }));
      pending[2]!.resolve(Response.json({ round: 2 }));
      await stale;
      await refreshed;
    });
    await waitFor(() => expect(result.current.data).toEqual({ round: 2 }));
  });

  it('asks nothing while the session is not known, or without a space', async () => {
    auth.isLoading = true;
    renderHook(() => useSpaceEnergy('garden'), { wrapper });
    renderHook(() => useSpaceEnergy(undefined), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
