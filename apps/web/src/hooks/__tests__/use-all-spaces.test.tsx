// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import useSWR, { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The list of all spaces is public: it is requested once, not once signed out
 * and once more when the session's token arrives. `useJwt` is mocked so that
 * a hook that still keyed on the token would be caught asking twice.
 */

const session = vi.hoisted(() => ({ jwt: undefined as string | undefined }));

vi.mock('@hypha-platform/core/client', () => ({
  useJwt: () => ({ jwt: session.jwt, isLoadingJwt: false }),
}));

import { useAllSpaces } from '../use-all-spaces';

const LIST = '/api/v1/spaces?parentOnly=false';
const SPACES = [{ id: 1, slug: 'garden' }];

const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>();

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 5_000 }}>
    {children}
  </SWRConfig>
);

beforeEach(() => {
  session.jwt = undefined;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json(SPACES));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useAllSpaces', () => {
  it('asks once, and not again when the token arrives', async () => {
    const { result, rerender } = renderHook(() => useAllSpaces(), { wrapper });
    await waitFor(() => expect(result.current.spaces).toEqual(SPACES));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    session.jwt = 'token-sentinel';
    rerender();
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.spaces).toEqual(SPACES);
  });

  it('asks the public list, with no token', async () => {
    session.jwt = 'token-sentinel';
    const { result } = renderHook(() => useAllSpaces(), { wrapper });
    await waitFor(() => expect(result.current.spaces).toEqual(SPACES));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(LIST);
    expect(init.headers).not.toHaveProperty('Authorization');
    expect(JSON.stringify(init)).not.toContain('token-sentinel');
  });

  it('shares its request with the other reader of the same list', async () => {
    // The key `useDbSpaces({ parentOnly: false })` reads.
    const { result } = renderHook(
      () => ({
        all: useAllSpaces(),
        db: useSWR([LIST], ([url]) => fetch(url).then((res) => res.json())),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.all.spaces).toEqual(SPACES));
    expect(result.current.db.data).toEqual(SPACES);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
