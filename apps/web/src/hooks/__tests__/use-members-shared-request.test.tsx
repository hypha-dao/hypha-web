// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The members hook reads the roster page by page. Another reader of the same
 * page at the same moment (a second roster on the screen, the discussion
 * thread's mention list) shares the request, unless it is another caller:
 * the roster of a restricted space answers by token.
 */

const auth = vi.hoisted(() => ({ token: 'token-of-member' as string | null }));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ getAccessToken: async () => auth.token }),
}));
// Types only.
vi.mock('@hypha-platform/epics', () => ({}));
vi.mock('@hypha-platform/core/client', () => ({}));

import { forgetSharedGets, sharedGet } from '@hypha-platform/core/shared-get';
import { spaceMembersPageUrl } from '@hypha-platform/core/swr-keys';
import { useMembers } from '../use-members';

const MEMBERS = 250;

const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>();

const person = (id: number) => ({ id, name: `Person ${id}` });

/** A roster only `token-of-member` may read, in pages. */
function answer(url: string, init?: RequestInit): Response {
  const token = (init?.headers as Record<string, string> | undefined)
    ?.Authorization;
  if (token !== 'Bearer token-of-member') {
    return new Response('Authentication required', { status: 401 });
  }
  const { searchParams } = new URL(url, 'https://hypha.test');
  const page = Number(searchParams.get('page'));
  const pageSize = Number(searchParams.get('pageSize'));
  const first = (page - 1) * pageSize;
  const count = Math.max(0, Math.min(pageSize, MEMBERS - first));
  return Response.json({
    persons: {
      data: Array.from({ length: count }, (_, i) => person(first + i + 1)),
      pagination: { hasNextPage: first + count < MEMBERS },
    },
    spaces: { data: [], pagination: { hasNextPage: false } },
  });
}

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig
    value={{
      provider: () => new Map(),
      dedupingInterval: 0,
      shouldRetryOnError: false,
    }}
  >
    {children}
  </SWRConfig>
);

const everyone = Array.from({ length: MEMBERS }, (_, i) => person(i + 1));

const pagesAsked = () =>
  fetchMock.mock.calls.map(([url]) =>
    Number(new URL(url, 'https://hypha.test').searchParams.get('page')),
  );

beforeEach(() => {
  auth.token = 'token-of-member';
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url, init) => answer(url, init));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  forgetSharedGets(() => true);
  vi.unstubAllGlobals();
});

describe('useMembers', () => {
  it('reads every page of the whole roster, at the URLs it always used', async () => {
    const { result } = renderHook(
      () => useMembers({ spaceSlug: 'garden', paginationDisabled: true }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.persons.data).toEqual(everyone));
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      spaceMembersPageUrl('garden', 1, 100),
      spaceMembersPageUrl('garden', 2, 100),
      spaceMembersPageUrl('garden', 3, 100),
    ]);
    expect(fetchMock.mock.calls[0]![1]?.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer token-of-member',
    });
    expect(result.current.error).toBeUndefined();
  });

  it('shares each page with a reader of the same page at the same moment', async () => {
    // Two rosters of the same space that do not share an SWR entry (their
    // keys differ) and the thread's mention list, all opening together.
    const { result } = renderHook(
      () => ({
        whole: useMembers({ spaceSlug: 'garden', paginationDisabled: true }),
        firstPage: useMembers({ spaceSlug: 'garden', page: 1, pageSize: 100 }),
      }),
      { wrapper },
    );
    await waitFor(() =>
      expect(result.current.whole.persons.data).toEqual(everyone),
    );
    await waitFor(() =>
      expect(result.current.firstPage.persons.data).toEqual(
        everyone.slice(0, 100),
      ),
    );
    // Page 1 once for both, then pages 2 and 3 for the whole roster.
    expect(pagesAsked()).toEqual([1, 2, 3]);
  });

  it('a visitor and a member never share: each gets the answer to its own request', async () => {
    // Someone else (signed out) is waiting for the same page.
    const visitor = sharedGet(spaceMembersPageUrl('garden', 1, 100), {});
    const { result } = renderHook(
      () => useMembers({ spaceSlug: 'garden', page: 1, pageSize: 100 }),
      { wrapper },
    );
    await waitFor(() =>
      expect(result.current.persons.data).toEqual(everyone.slice(0, 100)),
    );
    const refused = await visitor;
    expect(refused).toMatchObject({ kind: 'http-error', status: 401 });
    expect(refused).not.toHaveProperty('data');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps its error for a refused roster', async () => {
    auth.token = null;
    const { result } = renderHook(
      () => useMembers({ spaceSlug: 'garden', page: 1, pageSize: 100 }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.error).toBeDefined());
    expect((result.current.error as Error).message).toBe(
      'Failed to fetch members (401): Authentication required',
    );
    expect(result.current.persons.data).toBeUndefined();
    expect(fetchMock.mock.calls[0]![1]?.headers).toEqual({
      'Content-Type': 'application/json',
    });
  });

  it('after a change to the roster, reads it again instead of taking an answer sent before', async () => {
    // `updateMembers` refreshes through SWR's global `mutate`, which only
    // sees the default cache: this test uses it, with a space of its own.
    const defaultCache = ({ children }: { children: React.ReactNode }) => (
      <SWRConfig value={{ dedupingInterval: 0, shouldRetryOnError: false }}>
        {children}
      </SWRConfig>
    );
    const { result } = renderHook(
      () => useMembers({ spaceSlug: 'meadow', page: 1, pageSize: 100 }),
      { wrapper: defaultCache },
    );
    await waitFor(() => expect(result.current.persons.data).toBeDefined());
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // A request from before the change, still on its way.
    let release: (response: Response) => void = () => undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );
    const before = sharedGet(spaceMembersPageUrl('meadow', 1, 100), {
      Authorization: 'Bearer token-of-member',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      await result.current.updateMembers();
    });
    // Its own request, answered while the older one is still waiting.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.persons.data).toEqual(everyone.slice(0, 100));

    release(Response.json({ persons: { data: [] } }));
    expect(await before).toMatchObject({ data: { persons: { data: [] } } });
    expect(result.current.persons.data).toEqual(everyone.slice(0, 100));
  });

  it('asks nothing without a space', async () => {
    renderHook(() => useMembers({ paginationDisabled: true }), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
