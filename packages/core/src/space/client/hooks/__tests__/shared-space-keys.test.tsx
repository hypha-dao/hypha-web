// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import useSWR, { SWRConfig, unstable_serialize, type Cache } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A space and its organisation tree are public: each is one entry per URL,
 * whoever reads it. `useJwt` is mocked so that a hook that still keyed on the
 * token would be caught asking twice.
 */

const session = vi.hoisted(() => ({ jwt: undefined as string | undefined }));

vi.mock('../../../../people/client/hooks/useJwt', () => ({
  useJwt: () => ({ jwt: session.jwt, isLoadingJwt: false }),
}));

import {
  spaceBySlugKey,
  spaceOrganisationKey,
} from '../../../../common/swr-keys';
import { fetchJson } from '../../../../common/fetch-json';
import { useOrganisationSpacesBySingleSlug } from '../useOrganisationSpacesBySingleSlug';
import { useSpaceBySlug } from '../useSpaceBySlug';

const ORGANISATION = '/api/v1/spaces/garden/organisation';
const SPACE = '/api/v1/spaces/garden';
const TREE = [
  { id: 1, slug: 'garden' },
  { id: 2, slug: 'orchard' },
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

/** The top menu's reader of the same two URLs (`connected-menu-top.tsx`). */
const useMenuTopReaders = (slug: string) => ({
  space: useSWR(spaceBySlugKey(slug), (url: string) =>
    fetchJson(url, { cache: 'no-store' }, 'space'),
  ),
  organisation: useSWR(spaceOrganisationKey(slug), (url: string) =>
    fetchJson(url, { cache: 'no-store' }, 'organisation spaces'),
  ),
});

const callsTo = (url: string) =>
  fetchMock.mock.calls.filter(([called]) => called === url);

beforeEach(() => {
  session.jwt = undefined;
  cache = new Map() as unknown as Cache;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url) =>
    Response.json(url === ORGANISATION ? TREE : { id: 1, slug: 'garden' }),
  );
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useOrganisationSpacesBySingleSlug', () => {
  it('shares one request with the other reader of the tree', async () => {
    session.jwt = 'token-sentinel';
    const { result } = renderHook(
      () => ({
        hook: useOrganisationSpacesBySingleSlug('garden'),
        menu: useMenuTopReaders('garden'),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.hook.spaces).toEqual(TREE));
    expect(result.current.menu.organisation.data).toEqual(TREE);
    expect(callsTo(ORGANISATION)).toHaveLength(1);
    // One entry, under the shared key; none under the token.
    expect(cache.get(unstable_serialize(ORGANISATION))?.data).toEqual(TREE);
    expect(
      cache.get(unstable_serialize([ORGANISATION, 'token-sentinel'])),
    ).toBeUndefined();
  });

  it('asks for the public tree with no token, and not again when the token is renewed', async () => {
    session.jwt = 'token-sentinel';
    const { result, rerender } = renderHook(
      () => useOrganisationSpacesBySingleSlug('garden'),
      { wrapper },
    );
    await waitFor(() => expect(result.current.spaces).toEqual(TREE));
    const [, init] = callsTo(ORGANISATION)[0] as [string, RequestInit];
    expect(init.headers).not.toHaveProperty('Authorization');
    expect(JSON.stringify(init)).not.toContain('token-sentinel');

    session.jwt = 'renewed-token-sentinel';
    rerender();
    await act(async () => {
      await Promise.resolve();
    });
    expect(callsTo(ORGANISATION)).toHaveLength(1);
    expect(result.current.spaces).toEqual(TREE);
  });

  it('still reads nothing for a visitor, even when the tree is already cached', async () => {
    // Signed out: the top menu has loaded the tree for the page.
    const { result } = renderHook(
      () => ({
        hook: useOrganisationSpacesBySingleSlug('garden'),
        menu: useMenuTopReaders('garden'),
      }),
      { wrapper },
    );
    await waitFor(() =>
      expect(result.current.menu.organisation.data).toEqual(TREE),
    );
    // As before the keys were shared: no request of its own, no spaces.
    expect(callsTo(ORGANISATION)).toHaveLength(1);
    expect(result.current.hook.spaces).toEqual([]);
    expect(result.current.hook.isLoading).toBe(false);
  });

  it('keeps the same empty list between renders while there is nothing to show', () => {
    const { result, rerender } = renderHook(
      () => useOrganisationSpacesBySingleSlug('garden'),
      { wrapper },
    );
    const first = result.current.spaces;
    rerender();
    expect(result.current.spaces).toBe(first);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('useSpaceBySlug', () => {
  it('shares one request with the other reader of the space', async () => {
    const { result } = renderHook(
      () => ({
        hook: useSpaceBySlug('garden'),
        menu: useMenuTopReaders('garden'),
      }),
      { wrapper },
    );
    await waitFor(() =>
      expect(result.current.hook.space).toEqual({ id: 1, slug: 'garden' }),
    );
    expect(result.current.menu.space.data).toEqual({ id: 1, slug: 'garden' });
    expect(callsTo(SPACE)).toHaveLength(1);
  });

  it('asks nothing without a slug', async () => {
    renderHook(() => useSpaceBySlug(''), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
