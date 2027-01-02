// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Public endpoints are requested once, not once signed out and once more when
 * the session's token arrives. `useJwt` is mocked so that a hook that still
 * keyed on the token would be caught asking twice.
 */

const session = vi.hoisted(() => ({ jwt: undefined as string | undefined }));

vi.mock('@hypha-platform/core/client', () => ({
  useJwt: () => ({ jwt: session.jwt, isLoadingJwt: false }),
  fetchJson: async (url: string, init?: RequestInit) =>
    (await fetch(url, init)).json(),
}));

import { usePersonByWeb3Address } from '../use-person-by-web3-address';

const ADDRESS = '0x00000000000000000000000000000000000a11ce' as const;

const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>();

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    {children}
  </SWRConfig>
);

beforeEach(() => {
  session.jwt = undefined;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json({ slug: 'alice' }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('usePersonByWeb3Address', () => {
  it('asks once, and not again when the token arrives', async () => {
    const { result, rerender } = renderHook(
      () => usePersonByWeb3Address(ADDRESS),
      { wrapper },
    );
    await waitFor(() =>
      expect(result.current.person).toEqual({ slug: 'alice' }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);

    session.jwt = 'token-sentinel';
    rerender();
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.person).toEqual({ slug: 'alice' });
  });

  it('asks the public address, with no token, signed in or not', async () => {
    session.jwt = 'token-sentinel';
    const { result } = renderHook(() => usePersonByWeb3Address(ADDRESS), {
      wrapper,
    });
    await waitFor(() => expect(result.current.person).toBeDefined());

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/v1/people/by-web3-address/${ADDRESS}`);
    expect(init.headers).not.toHaveProperty('Authorization');
    expect(JSON.stringify(init)).not.toContain('token-sentinel');
  });

  it('asks nothing without an address', async () => {
    renderHook(() => usePersonByWeb3Address('' as `0x${string}`), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
