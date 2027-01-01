// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';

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
  // As the real hook: a signed-in member without a token yet is still loading.
  useJwt: () => ({
    jwt: auth.jwt ?? undefined,
    isLoadingJwt: Boolean(auth.memberId) && !auth.jwt,
  }),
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

  it('asks the API for the suggested spaces, and says nothing about which', async () => {
    const fetchMock = vi.fn(async () => Response.json({ spaces: [] }));
    vi.stubGlobal('fetch', fetchMock);
    renderHook(() => useHomeRecommendations({ enabled: true }), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const url = new URL(
      String((fetchMock.mock.calls[0] as unknown[])[0]),
      'http://localhost',
    );
    expect(url.pathname).toBe('/api/v1/people/me/home/recommendations');
    // The server knows the three spaces and the caller's own: nothing is sent.
    expect([...url.searchParams.keys()]).toEqual([]);
  });

  it('gives the member who signs in next nothing of what the member before was suggested', async () => {
    const A = 'did:privy:member-a';
    const B = 'did:privy:member-b';
    const energy = { id: 658, slug: 'hypha-energy', title: 'Hypha Energy' };
    const flywheel = { id: 844, slug: 'hypha-flywheel', title: 'Flywheel' };
    let answerB: (response: Response) => void = () => undefined;
    const fetchMock = vi.fn(
      async (_url: unknown, init?: { headers?: Record<string, string> }) =>
        init?.headers?.Authorization === 'Bearer token-a'
          ? Response.json({ spaces: [energy] })
          : new Promise<Response>((resolve) => {
              answerB = resolve;
            }),
    );
    vi.stubGlobal('fetch', fetchMock);
    auth.memberId = A;
    auth.jwt = 'token-a';
    try {
      const { result, rerender } = renderHook(
        () => useHomeRecommendations({ enabled: true }),
        { wrapper },
      );
      await waitFor(() =>
        expect(result.current.recommendations?.spaces).toEqual([energy]),
      );

      // B signs in on the same page; B's own answer has not arrived.
      auth.memberId = B;
      auth.jwt = 'token-b';
      rerender();
      expect(result.current.recommendations).toBeUndefined();
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(result.current.recommendations).toBeUndefined();

      await act(async () => {
        answerB(Response.json({ spaces: [flywheel] }));
      });
      await waitFor(() =>
        expect(result.current.recommendations?.spaces).toEqual([flywheel]),
      );
    } finally {
      auth.memberId = 'did:privy:sentinel-member';
      auth.jwt = 'sentinel-token-987654321';
    }
  });

  it('asks for nothing, and has nothing, from the moment a sign-out starts', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ spaces: [{ id: 658, slug: 'hypha-energy' }] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { result, rerender } = renderHook(
        () => useHomeRecommendations({ enabled: true }),
        { wrapper },
      );
      await waitFor(() =>
        expect(result.current.recommendations?.spaces).toHaveLength(1),
      );
      auth.loggingOut = true;
      rerender();
      expect(result.current.recommendations).toBeUndefined();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      auth.loggingOut = false;
    }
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

describe('useHomeFeed when the account changes while Home stays open', () => {
  const MEMBER_B = 'did:privy:another-member';
  const TOKEN_B = 'another-token-123456789';
  const feedOfA = homeFeed({
    person: { id: 11, slug: 'member-a', name: 'Member A', nickname: null },
  });
  const feedOfB = homeFeed({
    person: { id: 22, slug: 'member-b', name: 'Member B', nickname: null },
    proposals: [],
    quests: [],
  });

  type Asked = { url: string; token: string; method: string };

  /** The feed route: A's feed for A's token, and `forB` for B's. */
  function server(forB: () => Response | Promise<Response>) {
    const asked: Asked[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown, init?: RequestInit) => {
        const token =
          (init?.headers as Record<string, string> | undefined)
            ?.Authorization ?? '';
        asked.push({
          url: String(input),
          token,
          method: init?.method ?? 'GET',
        });
        return token === `Bearer ${TOKEN_B}` ? forB() : Response.json(feedOfA);
      }),
    );
    return asked;
  }

  const withTokenOfB = (request: Asked) =>
    request.token === `Bearer ${TOKEN_B}`;

  /** The hook, and the feed every one of its renders gave. */
  function mount() {
    const seen: Array<ReturnType<typeof useHomeFeed>['feed']> = [];
    const view = renderHook(
      () => {
        const value = useHomeFeed();
        seen.push(value.feed);
        return value;
      },
      { wrapper },
    );
    return { ...view, seen };
  }

  /** No render gave anything that is A's. */
  const expectNothingOfA = (seen: unknown[]) =>
    expect(JSON.stringify(seen)).not.toContain('Member A');

  function switchToB(jwt: string | null = TOKEN_B) {
    auth.memberId = MEMBER_B;
    auth.jwt = jwt;
  }

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    auth.memberId = 'did:privy:sentinel-member';
    auth.jwt = 'sentinel-token-987654321';
  });

  it("never gives the feed of the account before while the next account's is read", async () => {
    let release: (() => void) | null = null;
    const asked = server(async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return Response.json(feedOfB);
    });
    const { result, rerender, seen } = mount();
    await waitFor(() =>
      expect(result.current.feed?.person.name).toBe('Member A'),
    );

    switchToB();
    const switchedAt = seen.length;
    rerender();
    // At once, before B's read has even been sent: no feed, and not A's.
    expect(result.current.feed).toBeUndefined();
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(asked.filter(withTokenOfB)).toHaveLength(1));
    expect(result.current.feed).toBeUndefined();
    expect(result.current.isLoading).toBe(true);
    expect(result.current.error).toBeUndefined();

    await act(async () => {
      release?.();
    });
    await waitFor(() =>
      expect(result.current.feed?.person.name).toBe('Member B'),
    );
    expect(result.current.isLoading).toBe(false);

    const after = seen.slice(switchedAt);
    expect(after.length).toBeGreaterThan(1);
    expectNothingOfA(after);
  });

  it("never gives it when the next account's read fails", async () => {
    // A refusal: not one of the failures the hook reads again by itself.
    const asked = server(() =>
      Response.json({ error: 'Forbidden' }, { status: 403 }),
    );
    const { result, rerender, seen } = mount();
    await waitFor(() =>
      expect(result.current.feed?.person.name).toBe('Member A'),
    );

    switchToB();
    const switchedAt = seen.length;
    rerender();
    expect(result.current.feed).toBeUndefined();
    // The failure is said: there is no feed of B's to keep on screen.
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.feed).toBeUndefined();
    expect(result.current.isLoading).toBe(false);
    expect(asked.filter(withTokenOfB).length).toBeGreaterThanOrEqual(1);
    expect(seen.slice(switchedAt).every((feed) => feed === undefined)).toBe(
      true,
    );
  });

  it('never gives it when the next account has no profile: that is null, not the feed before', async () => {
    server(() => Response.json({ error: 'Not found' }, { status: 404 }));
    const { result, rerender, seen } = mount();
    await waitFor(() =>
      expect(result.current.feed?.person.name).toBe('Member A'),
    );

    switchToB();
    const switchedAt = seen.length;
    rerender();
    await waitFor(() => expect(result.current.feed).toBeNull());
    expect(result.current.isLoading).toBe(false);
    expectNothingOfA(seen.slice(switchedAt));
  });

  it("gives nothing, and asks nothing, until the next account's own token is there", async () => {
    const asked = server(() => Response.json(feedOfB));
    const { result, rerender, seen } = mount();
    await waitFor(() =>
      expect(result.current.feed?.person.name).toBe('Member A'),
    );
    const before = asked.length;

    // B is signed in; B's token has not been fetched yet.
    switchToB(null);
    const switchedAt = seen.length;
    rerender();
    expect(result.current.feed).toBeUndefined();
    expect(result.current.isLoading).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.feed).toBeUndefined();
    expect(asked).toHaveLength(before);

    auth.jwt = TOKEN_B;
    rerender();
    await waitFor(() =>
      expect(result.current.feed?.person.name).toBe('Member B'),
    );
    expect(asked.slice(before).every(withTokenOfB)).toBe(true);
    expectNothingOfA(seen.slice(switchedAt));
  });

  it('gives nothing once nobody is signed in', async () => {
    server(() => Response.json(feedOfB));
    const { result, rerender } = mount();
    await waitFor(() =>
      expect(result.current.feed?.person.name).toBe('Member A'),
    );

    auth.memberId = null;
    auth.jwt = null;
    rerender();
    expect(result.current.feed).toBeUndefined();
  });

  it("saves the next account's layout into its own feed, and leaves the feed before as it was", async () => {
    const layout = {
      order: ['my-adventures', 'waiting-on-you'],
      hidden: [],
      rail: [],
      hiddenMobile: [],
    };
    const asked: Asked[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown, init?: RequestInit) => {
        const token =
          (init?.headers as Record<string, string> | undefined)
            ?.Authorization ?? '';
        asked.push({
          url: String(input),
          token,
          method: init?.method ?? 'GET',
        });
        if (init?.method === 'PATCH') {
          return Response.json({ layout, saved: true });
        }
        return Response.json(token === `Bearer ${TOKEN_B}` ? feedOfB : feedOfA);
      }),
    );
    const { result, rerender } = mount();
    await waitFor(() =>
      expect(result.current.feed?.person.name).toBe('Member A'),
    );
    switchToB();
    rerender();
    await waitFor(() =>
      expect(result.current.feed?.person.name).toBe('Member B'),
    );

    await act(async () => {
      await result.current.saveLayout(layout as never);
    });
    expect(asked.find((request) => request.method === 'PATCH')?.token).toBe(
      `Bearer ${TOKEN_B}`,
    );
    expect(result.current.feed?.person.name).toBe('Member B');
    expect(result.current.feed?.homeLayout).toEqual(layout);

    // Back as A: A's own feed, without B's layout.
    auth.memberId = 'did:privy:sentinel-member';
    auth.jwt = 'sentinel-token-987654321';
    rerender();
    await waitFor(() =>
      expect(result.current.feed?.person.name).toBe('Member A'),
    );
    expect(result.current.feed?.homeLayout).toBeUndefined();
  });
});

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

describe('useHomeFeed the moment a sign-out starts', () => {
  const feedNamed = (name: string) =>
    homeFeed({ person: { id: 11, slug: 'member-a', name, nickname: null } });

  /** The feed route, answering with whatever `answer` gives at that time. */
  function server(answer: () => Response | Promise<Response>) {
    const asked: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        asked.push(String(input));
        return answer();
      }),
    );
    return asked;
  }

  function mount() {
    const seen: Array<ReturnType<typeof useHomeFeed>['feed']> = [];
    const view = renderHook(
      () => {
        const value = useHomeFeed();
        seen.push(value.feed);
        return value;
      },
      { wrapper },
    );
    return { ...view, seen };
  }

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    auth.memberId = 'did:privy:sentinel-member';
    auth.jwt = 'sentinel-token-987654321';
    auth.loggingOut = false;
  });

  it('gives no feed from that render on, though the session is still there, and reads nothing more', async () => {
    const asked = server(() => Response.json(feedNamed('Member A')));
    const { result, rerender, seen } = mount();
    await waitFor(() =>
      expect(result.current.feed?.person.name).toBe('Member A'),
    );
    const before = asked.length;

    // Logout was pressed: still authenticated, still with a token.
    auth.loggingOut = true;
    const startedAt = seen.length;
    rerender();
    expect(result.current.feed).toBeUndefined();
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.feed).toBeUndefined();
    expect(seen.slice(startedAt).every((feed) => feed === undefined)).toBe(
      true,
    );
    expect(asked).toHaveLength(before);

    // The session has ended.
    auth.memberId = null;
    auth.jwt = null;
    auth.loggingOut = false;
    rerender();
    expect(result.current.feed).toBeUndefined();
    expect(JSON.stringify(seen.slice(startedAt))).not.toContain('Member A');
  });

  it('drops what it read: nothing of the member is left in the cache, and a Home opened after that reads again', async () => {
    const { shared, held } = sharedCache();
    const asked = server(() => Response.json(feedNamed('Member A')));
    const first = renderHook(() => useHomeFeed(), { wrapper: shared });
    await waitFor(() =>
      expect(first.result.current.feed?.person.name).toBe('Member A'),
    );
    expect(held()).toContain('Member A');

    auth.loggingOut = true;
    first.rerender();
    await act(async () => {
      await Promise.resolve();
    });
    expect(held()).not.toContain('Member A');
    first.unmount();

    // The sign-out failed, or the member signed in again: a Home opened now
    // has nothing from before to show, and reads the feed.
    auth.loggingOut = false;
    const before = asked.length;
    const second = renderHook(() => useHomeFeed(), { wrapper: shared });
    expect(second.result.current.feed).toBeUndefined();
    expect(second.result.current.isLoading).toBe(true);
    await waitFor(() =>
      expect(second.result.current.feed?.person.name).toBe('Member A'),
    );
    expect(asked.length).toBe(before + 1);
  });

  it('does not take in a read that was on its way when the sign-out started', async () => {
    const { shared, held } = sharedCache();
    let release: ((response: Response) => void) | null = null;
    let hold = false;
    server(() => {
      if (!hold) return Response.json(feedNamed('Member A'));
      return new Promise<Response>((resolve) => {
        release = resolve;
      });
    });
    const { result, rerender } = renderHook(() => useHomeFeed(), {
      wrapper: shared,
    });
    await waitFor(() =>
      expect(result.current.feed?.person.name).toBe('Member A'),
    );

    // A refresh is on its way...
    hold = true;
    act(() => result.current.retry());
    await waitFor(() => expect(release).not.toBeNull());
    const onItsWay = release as unknown as (response: Response) => void;
    // ...when Logout is pressed.
    auth.loggingOut = true;
    rerender();
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      onItsWay(Response.json(feedNamed('Member A, late')));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(result.current.feed).toBeUndefined();
    // The late answer was not kept.
    expect(held()).not.toContain('Member A');
  });
});
