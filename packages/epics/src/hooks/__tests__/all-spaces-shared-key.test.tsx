// @vitest-environment jsdom
import React from 'react';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import useSWR, { SWRConfig, unstable_serialize, type Cache } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The list of all spaces (several hundred KB) was cached three times: under
 * `[endpoint]`, under the bare endpoint and under `[endpoint, token]`. Every
 * reader now takes `allSpacesKey()`: mounted together they send one request.
 */

vi.mock('@hypha-platform/core/client', () => ({
  useMe: () => ({
    person: { address: '0x00000000000000000000000000000000000a11ce' },
  }),
}));
vi.mock('../../spaces/hooks/use-member-web3-space-ids', () => ({
  useMemberWeb3SpaceIds: () => ({ web3SpaceIds: [11n, 33n] }),
}));

import { allSpacesKey } from '@hypha-platform/core/swr-keys';
import { useDbSpaces } from '../use-db-spaces';
import { useMemberNamedSpaces } from '../../network-exchange/use-member-named-spaces';

const LIST = '/api/v1/spaces?parentOnly=false';
const SPACES = [
  { id: 1, slug: 'orchard', title: 'Orchard', web3SpaceId: 33, logoUrl: 'o' },
  { id: 2, slug: 'garden', title: 'Garden', web3SpaceId: 11, logoUrl: null },
  // Not a space of the member.
  { id: 3, slug: 'meadow', title: 'Meadow', web3SpaceId: 22 },
  // No on-chain id yet.
  { id: 4, slug: 'draft', title: 'Draft', web3SpaceId: null },
];

const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>();
let cache: Cache;

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig
    value={{ provider: () => cache as never, dedupingInterval: 5_000 }}
  >
    {children}
  </SWRConfig>
);

/**
 * The reader in the spaces switcher and the AI panel header: the list as the
 * route returned it, under the shared key.
 */
const useSwitcherReader = () =>
  useSWR(allSpacesKey(), async ([url]) => {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    return response.json();
  });

beforeEach(() => {
  cache = new Map() as unknown as Cache;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json(SPACES));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('readers of the list of all spaces', () => {
  it('send one request when mounted together, and each gets its own view of it', async () => {
    const { result } = renderHook(
      () => ({
        db: useDbSpaces({ parentOnly: false }),
        named: useMemberNamedSpaces(),
        switcher: useSwitcherReader(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.db.spaces).toEqual(SPACES));
    await waitFor(() => expect(result.current.named).toHaveLength(2));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(LIST);

    // The entry holds the list as the route returned it: every reader maps
    // it after reading, so none changes what the others see.
    expect(cache.get(unstable_serialize([LIST]))?.data).toEqual(SPACES);
    expect(result.current.switcher.data).toEqual(SPACES);
    expect(result.current.db.isLoading).toBe(false);
    // The member's spaces only, by title.
    expect(result.current.named).toEqual([
      {
        slug: 'garden',
        title: 'Garden',
        logoUrl: null,
        ecosystemLogoUrlLight: undefined,
        ecosystemLogoUrlDark: undefined,
      },
      {
        slug: 'orchard',
        title: 'Orchard',
        logoUrl: 'o',
        ecosystemLogoUrlLight: undefined,
        ecosystemLogoUrlDark: undefined,
      },
    ]);
    // Nothing is left under the shapes that used to split the list.
    expect(cache.get(unstable_serialize(LIST))).toBeUndefined();
  });

  it('a reader mounted later reads the entry instead of asking again', async () => {
    const first = renderHook(() => useDbSpaces({ parentOnly: false }), {
      wrapper,
    });
    await waitFor(() => expect(first.result.current.spaces).toEqual(SPACES));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = renderHook(() => useMemberNamedSpaces(), { wrapper });
    // From the cache, at the first render.
    expect(second.result.current.map((space) => space.slug)).toEqual([
      'garden',
      'orchard',
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps another list of spaces in its own entry', async () => {
    const { result } = renderHook(
      () => ({
        all: useDbSpaces({ parentOnly: false }),
        some: useDbSpaces({ web3SpaceIds: SOME_IDS, parentOnly: false }),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.some.spaces).toEqual(SPACES));
    await waitFor(() => expect(result.current.all.spaces).toEqual(SPACES));
    expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual([
      LIST,
      '/api/v1/spaces?web3SpaceIds=11%2C33&parentOnly=false',
    ]);
  });
});

const SOME_IDS = [11, 33];
