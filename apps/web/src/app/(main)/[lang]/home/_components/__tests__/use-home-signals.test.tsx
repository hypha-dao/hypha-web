// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MemberHomeSignal } from '@hypha-platform/core/member-home-feed';

const auth = vi.hoisted(() => ({
  memberId: 'did:privy:sentinel-member' as string | null,
  jwt: 'sentinel-token-987654321' as string | null,
  /** A sign-out has started; the session has not ended yet. */
  loggingOut: false,
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    isAuthenticated: Boolean(auth.memberId),
    isLoading: false,
    isLoggingOut: auth.loggingOut,
    user: auth.memberId ? { id: auth.memberId } : null,
  }),
}));
vi.mock('@hypha-platform/core/use-jwt', () => ({
  useJwt: () => ({
    jwt: auth.jwt ?? undefined,
    isLoadingJwt: Boolean(auth.memberId) && !auth.jwt,
  }),
}));

import { type HomeSignalsQuery, useHomeSignals } from '../use-home-signals';
import { homeSignal } from './home-test-utils';

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <SWRConfig
      value={{
        provider: () => new Map(),
        dedupingInterval: 0,
        errorRetryCount: 0,
      }}
    >
      {children}
    </SWRConfig>
  );
}

const signals = (count: number, from = 1) =>
  Array.from({ length: count }, (_, index) =>
    homeSignal({
      id: from + index,
      slug: `signal-${from + index}`,
      title: `Signal ${from + index}`,
    }),
  );

type Request = { url: URL; token: string | null };

/**
 * The signals endpoint over a list held in the test: it pages the list by a
 * cursor (`after-<rows already sent>`), and counts all of it.
 */
function server(all: MemberHomeSignal[]) {
  const state = {
    all,
    requests: [] as Request[],
    /** Answers a request itself; `undefined` leaves it to the list. */
    intercept: null as null | ((request: Request) => Response | undefined),
  };
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const request = {
      url,
      token:
        (init?.headers as Record<string, string> | undefined)?.Authorization ??
        null,
    };
    state.requests.push(request);
    const intercepted = state.intercept?.(request);
    if (intercepted) return intercepted;
    const query = url.searchParams.get('q') ?? '';
    const matching = state.all.filter((signal) =>
      signal.title.toLowerCase().includes(query.toLowerCase()),
    );
    const limit = Number(url.searchParams.get('limit'));
    const start = Number(
      (url.searchParams.get('cursor') ?? 'after-0').replace('after-', ''),
    );
    const end = start + limit;
    return Response.json({
      items: matching.slice(start, end),
      total: matching.length,
      nextCursor: end < matching.length ? `after-${end}` : null,
      facets: {
        spaces: [{ slug: 'hypha', count: matching.length }],
        time: { all: matching.length, week: 1, month: 2 },
        types: [{ type: 'Opportunity', count: matching.length }],
      },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return state;
}

const params = (request?: Request) =>
  Object.fromEntries(
    [...new Set(request?.url.searchParams.keys() ?? [])].map((key) => [
      key,
      request!.url.searchParams.getAll(key).join(','),
    ]),
  );

/** One cache for several mounts, as the pages of the app share one. */
function sharedCache() {
  const cache = new Map<string, { data?: unknown }>();
  const shared = ({ children }: { children: React.ReactNode }) => (
    <SWRConfig
      value={{
        provider: () => cache,
        dedupingInterval: 0,
        errorRetryCount: 0,
      }}
    >
      {children}
    </SWRConfig>
  );
  /** Everything the cache still holds as data, as text. */
  const held = () =>
    JSON.stringify([...cache.values()].map((state) => state?.data ?? null));
  return { shared, held };
}

describe('useHomeSignals', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    auth.memberId = 'did:privy:sentinel-member';
    auth.jwt = 'sentinel-token-987654321';
    auth.loggingOut = false;
  });

  it('reads the first page of latest activity, with the token, and counts every signal', async () => {
    const api = server(signals(45));
    const { result } = renderHook(() => useHomeSignals({ sort: 'activity' }), {
      wrapper,
    });
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.signals).toHaveLength(20));
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0]?.url.pathname).toBe(
      '/api/v1/people/me/home/signals',
    );
    // No cursor, and no filter that was not chosen.
    expect(params(api.requests[0])).toEqual({ sort: 'activity', limit: '20' });
    expect(api.requests[0]?.token).toBe('Bearer sentinel-token-987654321');
    expect(result.current).toMatchObject({
      total: 45,
      hasMore: true,
      isLoading: false,
      isLoadingMore: false,
      stale: false,
      error: null,
    });
    expect(result.current.facets.time).toEqual({ all: 45, week: 1, month: 2 });
  });

  it('reads the next pages from the server, down to the last signal', async () => {
    const api = server(signals(45));
    const { result } = renderHook(() => useHomeSignals({ sort: 'newest' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.signals).toHaveLength(20));

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.signals).toHaveLength(40));
    // The second page starts after the cursor the first page gave.
    expect(
      api.requests.some(
        (request) => request.url.searchParams.get('cursor') === 'after-20',
      ),
    ).toBe(true);
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.signals).toHaveLength(45));
    expect(
      api.requests.some(
        (request) => request.url.searchParams.get('cursor') === 'after-40',
      ),
    ).toBe(true);
    expect(result.current.signals.map((signal) => signal.id)).toEqual(
      Array.from({ length: 45 }, (_, index) => index + 1),
    );
    expect(result.current).toMatchObject({ total: 45, hasMore: false });

    // Nothing is left to read: another press asks for nothing.
    const before = api.requests.length;
    act(() => result.current.loadMore());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.requests).toHaveLength(before);
  });

  it('lists a signal once when it moved between two reads', async () => {
    const api = server(signals(30));
    api.intercept = ({ url }) =>
      url.searchParams.get('cursor') === 'after-20'
        ? // Signal 20 was commented on meanwhile and comes again.
          Response.json({
            items: [...signals(1, 20), ...signals(9, 21)],
            total: 30,
            nextCursor: null,
            facets: {
              spaces: [],
              time: { all: 30, week: 0, month: 0 },
              types: [],
            },
          })
        : undefined;
    const { result } = renderHook(() => useHomeSignals({ sort: 'activity' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.signals).toHaveLength(20));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.hasMore).toBe(false));
    const ids = result.current.signals.map((signal) => signal.id);
    expect(ids).toHaveLength(29);
    expect(new Set(ids).size).toBe(29);
    // The last page is in: the total is what there is to show, so the list
    // offers no page that is not there.
    expect(result.current.total).toBe(29);
  });

  it('sends the chosen spaces, time, type and search', async () => {
    const api = server(signals(3));
    renderHook(
      () =>
        useHomeSignals({
          sort: 'newest',
          spaces: ['zeta-lab', 'hypha', 'zeta-lab'],
          time: 'week',
          type: ' Tension ',
          query: '  signal ',
        }),
      { wrapper },
    );
    await waitFor(() => expect(api.requests).toHaveLength(1));
    expect(params(api.requests[0])).toEqual({
      sort: 'newest',
      limit: '20',
      // Each space once, in one order whatever order they were chosen in.
      space: 'hypha,zeta-lab',
      time: 'week',
      type: 'Tension',
      q: 'signal',
    });
  });

  it('starts from the first page of a new question, and keeps the list while it is answered', async () => {
    const api = server(signals(45));
    const { result, rerender } = renderHook(
      (query: HomeSignalsQuery) => useHomeSignals(query),
      { wrapper, initialProps: { sort: 'activity', query: '' } },
    );
    await waitFor(() => expect(result.current.signals).toHaveLength(20));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.signals).toHaveLength(40));

    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const original = globalThis.fetch;
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
      await held;
      return original(...args);
    });

    rerender({ sort: 'activity', query: 'signal 4' });
    // The answer is on its way: the list of the question before stays.
    expect(result.current.signals).toHaveLength(40);
    expect(result.current.stale).toBe(true);
    expect(result.current.isLoading).toBe(false);

    release();
    // "Signal 4" and "Signal 40" to "Signal 45".
    await waitFor(() => expect(result.current.stale).toBe(false));
    expect(result.current.signals.map((signal) => signal.title)).toEqual([
      'Signal 4',
      'Signal 40',
      'Signal 41',
      'Signal 42',
      'Signal 43',
      'Signal 44',
      'Signal 45',
    ]);
    expect(result.current).toMatchObject({ total: 7, hasMore: false });
    const last = api.requests.at(-1);
    expect(params(last)).toEqual({
      sort: 'activity',
      limit: '20',
      q: 'signal 4',
    });
  });

  it('reports a failure of the first page, and reads again on refresh', async () => {
    const api = server(signals(3));
    api.intercept = () => new Response('nope', { status: 500 });
    const { result } = renderHook(() => useHomeSignals({ sort: 'activity' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current).toMatchObject({
      signals: [],
      total: 0,
      isLoading: false,
    });

    api.intercept = null;
    await act(() => result.current.refresh());
    await waitFor(() => expect(result.current.signals).toHaveLength(3));
    expect(result.current.error).toBeNull();
  });

  it('keeps the list when a later page fails, and asks for that page again', async () => {
    const api = server(signals(45));
    const { result } = renderHook(() => useHomeSignals({ sort: 'activity' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.signals).toHaveLength(20));

    api.intercept = ({ url }) =>
      url.searchParams.has('cursor')
        ? new Response('nope', { status: 500 })
        : undefined;
    act(() => result.current.loadMore());
    await waitFor(() =>
      expect(
        api.requests.some((request) => request.url.searchParams.has('cursor')),
      ).toBe(true),
    );
    await waitFor(() => expect(result.current.isLoadingMore).toBe(false));
    // The first page is still listed, and the widget shows no error.
    expect(result.current.signals).toHaveLength(20);
    expect(result.current.error).toBeNull();
    expect(result.current.hasMore).toBe(true);

    api.intercept = null;
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.signals).toHaveLength(40));
  });

  it('asks for nothing while it is switched off', async () => {
    const api = server(signals(3));
    const { result } = renderHook(
      () => useHomeSignals({ sort: 'activity' }, { enabled: false }),
      { wrapper },
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.requests).toEqual([]);
    expect(result.current).toMatchObject({ signals: [], isLoading: false });
  });

  it('reads every page it holds again on refresh, as after a vote', async () => {
    const api = server(signals(45));
    const { result } = renderHook(() => useHomeSignals({ sort: 'activity' }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.signals).toHaveLength(20));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.signals).toHaveLength(40));

    // A vote changed a signal of the second page.
    api.all = api.all.map((signal) =>
      signal.id === 25 ? { ...signal, title: 'Signal 25, voted' } : signal,
    );
    const before = api.requests.length;
    await act(() => result.current.refresh());
    await waitFor(() =>
      expect(
        result.current.signals.find((signal) => signal.id === 25)?.title,
      ).toBe('Signal 25, voted'),
    );
    expect(api.requests.length - before).toBe(2);
    expect(result.current.signals).toHaveLength(40);
  });

  describe('when the account changes while Home stays open', () => {
    const MEMBER_B = 'did:privy:another-member';
    const TOKEN_B = 'another-token-123456789';
    const NOTHING = {
      signals: [],
      total: 0,
      hasMore: false,
      stale: false,
      facets: {
        spaces: [],
        time: { all: 0, week: 0, month: 0 },
        types: [],
      },
    };
    const ofA = signals(45).map((signal) => ({
      ...signal,
      title: `Private signal of A ${signal.id}`,
    }));
    const ofB = [
      homeSignal({ id: 9001, slug: 'signal-of-b', title: 'Signal of B' }),
    ];
    const pageOfB = () =>
      Response.json({
        items: ofB,
        total: ofB.length,
        nextCursor: null,
        facets: {
          spaces: [{ slug: 'space-of-b', count: 1 }],
          time: { all: 1, week: 1, month: 1 },
          types: [{ type: 'Opportunity', count: 1 }],
        },
      });
    const withTokenOfB = (request: Request) =>
      request.token === `Bearer ${TOKEN_B}`;

    /** What a render gave that could be another member's. */
    const shown = (value: ReturnType<typeof useHomeSignals>) => ({
      signals: value.signals,
      total: value.total,
      facets: value.facets,
      hasMore: value.hasMore,
    });

    /** The hook, and what every one of its renders gave. */
    function mount(query: HomeSignalsQuery = { sort: 'activity' }) {
      const seen: Array<ReturnType<typeof shown>> = [];
      const view = renderHook(
        () => {
          const value = useHomeSignals(query);
          seen.push(shown(value));
          return value;
        },
        { wrapper },
      );
      return { ...view, seen };
    }

    /** No render gave a signal, a count or a facet of A's. */
    function expectNothingOfA(seen: Array<ReturnType<typeof shown>>) {
      const text = JSON.stringify(seen);
      expect(text).not.toContain('of A');
      // The space facet of A's list: `hypha`, counted by the stand-in server.
      expect(
        seen.flatMap((render) => render.facets.spaces.map(({ slug }) => slug)),
      ).not.toContain('hypha');
      expect(seen.map((render) => render.total)).not.toContain(45);
    }

    function switchToB(jwt: string | null = TOKEN_B) {
      auth.memberId = MEMBER_B;
      auth.jwt = jwt;
    }

    /** A's list, with two pages read, so there is more than one to keep out. */
    async function openAsA(
      api: ReturnType<typeof server>,
      query?: HomeSignalsQuery,
    ) {
      const view = mount(query);
      await waitFor(() => expect(view.result.current.signals).toHaveLength(20));
      act(() => view.result.current.loadMore());
      await waitFor(() => expect(view.result.current.signals).toHaveLength(40));
      expect(view.result.current.total).toBe(45);
      expect(api.requests.some(withTokenOfB)).toBe(false);
      return view;
    }

    it("never gives the signals of the account before while the next account's are read", async () => {
      const api = server(ofA);
      let release: (() => void) | null = null;
      let answer: ((response: Response) => void) | null = null;
      api.intercept = (request) => {
        if (!withTokenOfB(request)) return undefined;
        release = () => answer?.(pageOfB());
        return new Promise<Response>((resolve) => {
          answer = resolve;
        }) as unknown as Response;
      };
      const { result, rerender, seen } = await openAsA(api);

      switchToB();
      const switchedAt = seen.length;
      rerender();
      // At once, before B's read has even been sent: no list, count or facets.
      expect(result.current).toMatchObject({
        ...NOTHING,
        isLoading: true,
        error: null,
      });
      await waitFor(() => expect(release).not.toBeNull());
      expect(result.current).toMatchObject({ ...NOTHING, isLoading: true });

      await act(async () => {
        release?.();
      });
      await waitFor(() => expect(result.current.signals).toEqual(ofB));
      expect(result.current).toMatchObject({
        total: 1,
        hasMore: false,
        isLoading: false,
        stale: false,
        error: null,
      });
      expect(result.current.facets.spaces).toEqual([
        { slug: 'space-of-b', count: 1 },
      ]);

      const after = seen.slice(switchedAt);
      expect(after.length).toBeGreaterThan(1);
      expectNothingOfA(after);
    });

    it.each([
      ['no filter', { sort: 'activity' } as HomeSignalsQuery],
      [
        'the same filter',
        {
          sort: 'newest',
          spaces: ['hypha'],
          time: 'week',
        } as HomeSignalsQuery,
      ],
    ])(
      "never gives them when the next account's read fails, with %s",
      async (_name, query) => {
        const api = server(ofA);
        let fail = true;
        api.intercept = (request) => {
          if (!withTokenOfB(request)) return undefined;
          return fail
            ? Response.json({ error: 'Failed' }, { status: 500 })
            : pageOfB();
        };
        const { result, rerender, seen } = await openAsA(api, query);

        switchToB();
        const switchedAt = seen.length;
        rerender();
        expect(result.current).toMatchObject(NOTHING);
        // The failure is said: there is no list of B's to keep on screen.
        await waitFor(() => expect(result.current.error).not.toBeNull());
        expect(result.current).toMatchObject({ ...NOTHING, isLoading: false });
        expect(api.requests.filter(withTokenOfB).length).toBeGreaterThanOrEqual(
          1,
        );
        for (const render of seen.slice(switchedAt)) {
          expect(render).toMatchObject({ signals: [], total: 0 });
        }
        expectNothingOfA(seen.slice(switchedAt));

        fail = false;
        await act(async () => {
          await result.current.refresh();
        });
        await waitFor(() => expect(result.current.signals).toEqual(ofB));
        expect(result.current.error).toBeNull();
        expectNothingOfA(seen.slice(switchedAt));
      },
    );

    it("gives nothing, and asks nothing, until the next account's own token is there", async () => {
      const api = server(ofA);
      api.intercept = (request) =>
        withTokenOfB(request) ? pageOfB() : undefined;
      const { result, rerender, seen } = await openAsA(api);
      const before = api.requests.length;

      // B is signed in; B's token has not been fetched yet.
      switchToB(null);
      const switchedAt = seen.length;
      rerender();
      expect(result.current).toMatchObject({
        ...NOTHING,
        isLoading: true,
        error: null,
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(result.current).toMatchObject(NOTHING);
      expect(api.requests).toHaveLength(before);
      // Nothing of A's to read more of, either.
      act(() => result.current.loadMore());
      expect(api.requests).toHaveLength(before);

      auth.jwt = TOKEN_B;
      rerender();
      await waitFor(() => expect(result.current.signals).toEqual(ofB));
      expect(api.requests.slice(before).every(withTokenOfB)).toBe(true);
      expectNothingOfA(seen.slice(switchedAt));
    });

    it('gives nothing once nobody is signed in', async () => {
      const api = server(ofA);
      const { result, rerender } = await openAsA(api);

      auth.memberId = null;
      auth.jwt = null;
      rerender();
      expect(result.current).toMatchObject(NOTHING);
    });

    it('still keeps the list of the question before for the same member', async () => {
      const api = server(ofA);
      let release: (() => void) | null = null;
      const { result, rerender } = renderHook(
        (query: HomeSignalsQuery) => useHomeSignals(query),
        { wrapper, initialProps: { sort: 'activity' } as HomeSignalsQuery },
      );
      await waitFor(() => expect(result.current.signals).toHaveLength(20));
      let answer: ((response: Response) => void) | null = null;
      api.intercept = (request) => {
        if (request.url.searchParams.get('sort') !== 'newest') return undefined;
        release = () => {
          api.intercept = null;
          answer?.(
            Response.json({
              items: ofA.slice(0, 1),
              total: 1,
              nextCursor: null,
              facets: NOTHING.facets,
            }),
          );
        };
        return new Promise<Response>((resolve) => {
          answer = resolve;
        }) as unknown as Response;
      };
      rerender({ sort: 'newest' });
      await waitFor(() => expect(release).not.toBeNull());
      expect(result.current.stale).toBe(true);
      expect(result.current.signals).toHaveLength(20);
      await act(async () => {
        release?.();
      });
      await waitFor(() => expect(result.current.stale).toBe(false));
      expect(result.current.signals).toHaveLength(1);
    });
  });

  describe('the moment a sign-out starts', () => {
    const NOTHING = {
      signals: [],
      total: 0,
      hasMore: false,
      stale: false,
      facets: { spaces: [], time: { all: 0, week: 0, month: 0 }, types: [] },
    };

    /** Two pages read, so there is a list and its pages to drop. */
    async function open(
      api: ReturnType<typeof server>,
      inside: typeof wrapper = wrapper,
    ) {
      const seen: Array<{ titles: string[]; total: number }> = [];
      const view = renderHook(
        () => {
          const value = useHomeSignals({ sort: 'activity' });
          seen.push({
            titles: value.signals.map((signal) => signal.title),
            total: value.total,
          });
          return value;
        },
        { wrapper: inside },
      );
      await waitFor(() => expect(view.result.current.signals).toHaveLength(20));
      act(() => view.result.current.loadMore());
      await waitFor(() => expect(view.result.current.signals).toHaveLength(40));
      expect(api.requests.length).toBeGreaterThanOrEqual(2);
      return { ...view, seen };
    }

    it('gives no signals, count or facets from that render on, though the session is still there, and reads nothing more', async () => {
      const api = server(signals(45));
      const { result, rerender, seen } = await open(api);
      const before = api.requests.length;

      // Logout was pressed: still authenticated, still with a token.
      auth.loggingOut = true;
      const startedAt = seen.length;
      rerender();
      expect(result.current).toMatchObject({ ...NOTHING, error: null });
      await act(async () => {
        await Promise.resolve();
      });
      act(() => result.current.loadMore());
      expect(result.current).toMatchObject(NOTHING);
      expect(api.requests).toHaveLength(before);

      // The session has ended.
      auth.memberId = null;
      auth.jwt = null;
      auth.loggingOut = false;
      rerender();
      expect(result.current).toMatchObject(NOTHING);
      expect(seen.slice(startedAt)).toEqual(
        seen.slice(startedAt).map(() => ({ titles: [], total: 0 })),
      );
    });

    it('drops what it read, the list and its pages: nothing is left in the cache, and a Home opened after that reads again from the first page', async () => {
      const { shared, held } = sharedCache();
      const api = server(signals(45));
      const first = await open(api, shared);
      // The pages, and the list made of them.
      expect(held().match(/"Signal 1"/g)?.length).toBeGreaterThanOrEqual(2);

      auth.loggingOut = true;
      first.rerender();
      await act(async () => {
        await Promise.resolve();
      });
      expect(held()).not.toContain('Signal ');
      first.unmount();

      // The sign-out failed, or the member signed in again: a Home opened now
      // has nothing from before to show, and reads the signals.
      auth.loggingOut = false;
      const before = api.requests.length;
      const second = renderHook(() => useHomeSignals({ sort: 'activity' }), {
        wrapper: shared,
      });
      expect(second.result.current).toMatchObject({
        ...NOTHING,
        isLoading: true,
      });
      // How far the list had been read is remembered, not what was in it.
      await waitFor(() =>
        expect(second.result.current.signals.length).toBeGreaterThanOrEqual(20),
      );
      expect(api.requests.length).toBeGreaterThan(before);
      expect(api.requests[before]?.url.searchParams.get('cursor')).toBeNull();
    });
  });
});
