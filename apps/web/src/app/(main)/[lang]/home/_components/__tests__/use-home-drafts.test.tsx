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
  useJwt: () => ({ jwt: auth.jwt, isLoadingJwt: false }),
}));

import { useHomeDrafts } from '../use-home-drafts';
import { homeProposalDraft, homeQuestDraft } from './home-test-utils';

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

type Request = { url: URL; token: string | null };

function server(answer: (request: Request) => Response | Promise<Response>) {
  const requests: Request[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown, init?: RequestInit) => {
      const request = {
        url: new URL(String(input), 'http://localhost'),
        token:
          (init?.headers as Record<string, string> | undefined)
            ?.Authorization ?? null,
      };
      requests.push(request);
      return answer(request);
    }),
  );
  return requests;
}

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

describe('useHomeDrafts', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    auth.memberId = 'did:privy:sentinel-member';
    auth.jwt = 'sentinel-token-987654321';
    auth.loggingOut = false;
  });

  it("reads the signed-in person's own drafts, with their token, in the language asked", async () => {
    const drafts = [homeProposalDraft(), homeQuestDraft()];
    const requests = server(() => Response.json({ drafts }));
    const { result } = renderHook(() => useHomeDrafts('de'), { wrapper });
    expect(result.current.isLoading).toBe(true);
    expect(result.current.drafts).toBeUndefined();
    await waitFor(() => expect(result.current.drafts).toEqual(drafts));
    expect(result.current).toMatchObject({ isLoading: false, error: null });

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url.pathname).toBe('/api/v1/people/me/drafts');
    expect(Object.fromEntries(requests[0]!.url.searchParams)).toEqual({
      lang: 'de',
      limit: '100',
    });
    // Whose drafts they are is the token's to say: the request names nobody.
    expect(requests[0]?.token).toBe('Bearer sentinel-token-987654321');
  });

  it('names no space when none is chosen', async () => {
    const requests = server(() => Response.json({ drafts: [] }));
    const { result } = renderHook(() => useHomeDrafts('en', []), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(requests[0]?.url.searchParams.getAll('space')).toEqual([]);
    expect(result.current.stale).toBe(false);
  });

  it('sends the chosen spaces to the server, each once and in one order', async () => {
    const requests = server(() => Response.json({ drafts: [] }));
    const { result, rerender } = renderHook(
      ({ spaces }: { spaces: string[] }) => useHomeDrafts('en', spaces),
      {
        wrapper,
        initialProps: { spaces: ['hypha-platform', 'hypha-energy'] },
      },
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url.searchParams.getAll('space')).toEqual([
      'hypha-energy',
      'hypha-platform',
    ]);
    expect(requests[0]?.url.searchParams.get('limit')).toBe('100');
    expect(requests[0]?.token).toBe('Bearer sentinel-token-987654321');

    // The same spaces in another order, and one named twice: the same question.
    rerender({
      spaces: ['hypha-energy', 'hypha-platform', 'hypha-energy'],
    });
    expect(result.current.stale).toBe(false);
    expect(requests).toHaveLength(1);
  });

  it('asks the server again for a chosen space, and gets the older draft the first list did not reach', async () => {
    // The person's latest drafts are all elsewhere; the one in the chosen
    // space is older than every draft the unfiltered list returned.
    const latest = [homeProposalDraft()];
    const older = homeQuestDraft({
      key: 'quest:3',
      id: 3,
      title: 'An old quest draft',
      updatedAt: '2026-01-05T10:00:00.000Z',
    });
    let release: (() => void) | null = null;
    const requests = server(async ({ url }) => {
      const spaces = url.searchParams.getAll('space');
      if (spaces.length === 0) return Response.json({ drafts: latest });
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return Response.json({
        drafts: [older].filter((draft) => spaces.includes(draft.spaceSlug)),
      });
    });
    const { result, rerender } = renderHook(
      ({ spaces }: { spaces: string[] }) => useHomeDrafts('en', spaces),
      { wrapper, initialProps: { spaces: [] as string[] } },
    );
    await waitFor(() => expect(result.current.drafts).toEqual(latest));
    expect(result.current.drafts).not.toContainEqual(older);

    rerender({ spaces: ['hypha-platform'] });
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]?.url.searchParams.getAll('space')).toEqual([
      'hypha-platform',
    ]);
    // Until the answer arrives: the list of before, marked as such.
    expect(result.current.stale).toBe(true);
    expect(result.current.drafts).toEqual(latest);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();

    await act(async () => {
      release?.();
    });
    await waitFor(() => expect(result.current.stale).toBe(false));
    expect(result.current.drafts).toEqual([older]);
  });

  it('says so when the read for a chosen space fails, and does not pass the list of before off as the answer', async () => {
    const latest = [homeProposalDraft()];
    let fail = true;
    server(({ url }) => {
      if (url.searchParams.getAll('space').length === 0) {
        return Response.json({ drafts: latest });
      }
      return fail
        ? Response.json({ error: 'Failed to load drafts' }, { status: 500 })
        : Response.json({ drafts: [homeQuestDraft()] });
    });
    const { result, rerender } = renderHook(
      ({ spaces }: { spaces: string[] }) => useHomeDrafts('en', spaces),
      { wrapper, initialProps: { spaces: [] as string[] } },
    );
    await waitFor(() => expect(result.current.drafts).toEqual(latest));

    rerender({ spaces: ['hypha-platform'] });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.stale).toBe(true);

    fail = false;
    await act(async () => {
      await result.current.refresh();
    });
    await waitFor(() => expect(result.current.stale).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.drafts).toHaveLength(1);
  });

  describe('when the account changes while Home stays open', () => {
    const MEMBER_B = 'did:privy:another-member';
    const TOKEN_B = 'another-token-123456789';
    const ofA = [
      homeProposalDraft({ title: 'Private draft of A' }),
      homeQuestDraft({ title: 'Private quest draft of A' }),
    ];
    const ofB = [
      homeQuestDraft({ key: 'quest:77', id: 77, title: 'Draft of B' }),
    ];
    const isTokenOfB = (request: Request) =>
      request.token === `Bearer ${TOKEN_B}`;

    /** The hook, and the list every one of its renders gave. */
    function mount(spaces: string[] = []) {
      const seen: Array<ReturnType<typeof useHomeDrafts>['drafts']> = [];
      const view = renderHook(
        () => {
          const value = useHomeDrafts('en', spaces);
          seen.push(value.drafts);
          return value;
        },
        { wrapper },
      );
      return { ...view, seen };
    }

    function switchToB(jwt: string | null = TOKEN_B) {
      auth.memberId = MEMBER_B;
      auth.jwt = jwt;
    }

    it("never gives the drafts of the account before while the next account's are read", async () => {
      let release: (() => void) | null = null;
      const requests = server(async (request) => {
        if (!isTokenOfB(request)) return Response.json({ drafts: ofA });
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return Response.json({ drafts: ofB });
      });
      const { result, rerender, seen } = mount();
      await waitFor(() => expect(result.current.drafts).toEqual(ofA));

      switchToB();
      const switchedAt = seen.length;
      rerender();
      // At once, before B's read has even been sent: no list, and not A's.
      expect(result.current.drafts).toBeUndefined();
      expect(result.current).toMatchObject({
        isLoading: true,
        stale: false,
        error: null,
      });
      await waitFor(() => expect(requests.filter(isTokenOfB)).toHaveLength(1));
      expect(result.current.drafts).toBeUndefined();
      expect(result.current.isLoading).toBe(true);

      await act(async () => {
        release?.();
      });
      await waitFor(() => expect(result.current.drafts).toEqual(ofB));
      expect(result.current).toMatchObject({ isLoading: false, error: null });

      const after = seen.slice(switchedAt);
      expect(after.length).toBeGreaterThan(1);
      for (const drafts of after) {
        expect(drafts === undefined || drafts === result.current.drafts).toBe(
          true,
        );
      }
      expect(JSON.stringify(after)).not.toContain('of A');
    });

    it.each([
      ['every space', [] as string[]],
      ['the same chosen space', ['hypha-platform']],
    ])(
      "never gives them when the next account's read fails, with %s asked for",
      async (_name, spaces) => {
        let fail = true;
        const requests = server((request) => {
          if (!isTokenOfB(request)) return Response.json({ drafts: ofA });
          return fail
            ? Response.json({ error: 'Failed to load drafts' }, { status: 500 })
            : Response.json({ drafts: ofB });
        });
        const { result, rerender, seen } = mount(spaces);
        await waitFor(() => expect(result.current.drafts).toEqual(ofA));

        switchToB();
        const switchedAt = seen.length;
        rerender();
        expect(result.current.drafts).toBeUndefined();
        // The failure is said: there is no list of B's to keep on screen.
        await waitFor(() => expect(result.current.error).not.toBeNull());
        expect(result.current.drafts).toBeUndefined();
        expect(result.current).toMatchObject({
          isLoading: false,
          stale: false,
        });
        expect(requests.filter(isTokenOfB).length).toBeGreaterThanOrEqual(1);
        expect(
          seen.slice(switchedAt).every((drafts) => drafts === undefined),
        ).toBe(true);

        fail = false;
        await act(async () => {
          await result.current.refresh();
        });
        await waitFor(() => expect(result.current.drafts).toEqual(ofB));
        expect(result.current.error).toBeNull();
        expect(JSON.stringify(seen.slice(switchedAt))).not.toContain('of A');
      },
    );

    it("gives nothing, and asks nothing, until the next account's own token is there", async () => {
      const requests = server((request) =>
        Response.json({ drafts: isTokenOfB(request) ? ofB : ofA }),
      );
      const { result, rerender, seen } = mount();
      await waitFor(() => expect(result.current.drafts).toEqual(ofA));
      const before = requests.length;

      // B is signed in; B's token has not been fetched yet.
      switchToB(null);
      const switchedAt = seen.length;
      rerender();
      expect(result.current.drafts).toBeUndefined();
      expect(result.current).toMatchObject({ isLoading: true, error: null });
      await act(async () => {
        await Promise.resolve();
      });
      expect(result.current.drafts).toBeUndefined();
      expect(requests).toHaveLength(before);

      auth.jwt = TOKEN_B;
      rerender();
      await waitFor(() => expect(result.current.drafts).toEqual(ofB));
      expect(requests.slice(before).every(isTokenOfB)).toBe(true);
      expect(JSON.stringify(seen.slice(switchedAt))).not.toContain('of A');
    });

    it('gives nothing once nobody is signed in', async () => {
      server(() => Response.json({ drafts: ofA }));
      const { result, rerender } = mount();
      await waitFor(() => expect(result.current.drafts).toEqual(ofA));

      auth.memberId = null;
      auth.jwt = null;
      rerender();
      expect(result.current.drafts).toBeUndefined();
      expect(result.current.stale).toBe(false);
    });
  });

  it('is an empty list when the person has no drafts', async () => {
    server(() => Response.json({ drafts: [] }));
    const { result } = renderHook(() => useHomeDrafts('en'), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.drafts).toEqual([]);
    expect(result.current.error).toBeNull();
  });

  it('asks for nothing until there is a signed-in person with a token', () => {
    auth.jwt = null;
    const requests = server(() => Response.json({ drafts: [] }));
    const { result } = renderHook(() => useHomeDrafts('en'), { wrapper });
    expect(requests).toEqual([]);
    expect(result.current.drafts).toBeUndefined();
    expect(result.current.isLoading).toBe(true);
  });

  it('says the read failed, and reads again on refresh', async () => {
    let fail = true;
    const requests = server(() =>
      fail
        ? Response.json({ error: 'Failed to load drafts' }, { status: 500 })
        : Response.json({ drafts: [homeQuestDraft()] }),
    );
    const { result } = renderHook(() => useHomeDrafts('en'), { wrapper });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.drafts).toBeUndefined();
    expect(result.current.isLoading).toBe(false);

    fail = false;
    await act(async () => {
      await result.current.refresh();
    });
    await waitFor(() => expect(result.current.drafts).toHaveLength(1));
    expect(result.current.error).toBeNull();
    expect(requests.length).toBeGreaterThanOrEqual(2);
  });

  it('reads again when the tab is looked at again, so a published draft is gone', async () => {
    let drafts = [homeProposalDraft(), homeQuestDraft()];
    const requests = server(() => Response.json({ drafts }));
    const { result } = renderHook(() => useHomeDrafts('en'), { wrapper });
    await waitFor(() => expect(result.current.drafts).toHaveLength(2));
    const before = requests.length;

    // Published in the tab the row opened: the server no longer lists it.
    drafts = [homeQuestDraft()];
    // SWR holds focus reads back for a few seconds after the one before.
    const realNow = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(realNow + 10_000);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(result.current.drafts).toHaveLength(1));
    expect(requests.length).toBeGreaterThan(before);
  });

  describe('the moment a sign-out starts', () => {
    const mine = [
      homeProposalDraft({ title: 'Private draft of A' }),
      homeQuestDraft({ title: 'Private quest draft of A' }),
    ];

    it('gives no drafts from that render on, though the session is still there, and reads nothing more', async () => {
      const requests = server(() => Response.json({ drafts: mine }));
      const seen: Array<ReturnType<typeof useHomeDrafts>['drafts']> = [];
      const { result, rerender } = renderHook(
        () => {
          const value = useHomeDrafts('en');
          seen.push(value.drafts);
          return value;
        },
        { wrapper },
      );
      await waitFor(() => expect(result.current.drafts).toEqual(mine));
      const before = requests.length;

      // Logout was pressed: still authenticated, still with a token.
      auth.loggingOut = true;
      const startedAt = seen.length;
      rerender();
      expect(result.current.drafts).toBeUndefined();
      expect(result.current).toMatchObject({ stale: false, error: null });
      await act(async () => {
        await Promise.resolve();
      });
      expect(
        seen.slice(startedAt).every((drafts) => drafts === undefined),
      ).toBe(true);
      expect(requests).toHaveLength(before);

      // The session has ended.
      auth.memberId = null;
      auth.jwt = null;
      auth.loggingOut = false;
      rerender();
      expect(result.current.drafts).toBeUndefined();
      expect(JSON.stringify(seen.slice(startedAt))).not.toContain('of A');
    });

    it('drops what it read: nothing of the member is left in the cache, and a Home opened after that reads again', async () => {
      const { shared, held } = sharedCache();
      const requests = server(() => Response.json({ drafts: mine }));
      const first = renderHook(() => useHomeDrafts('en'), { wrapper: shared });
      await waitFor(() => expect(first.result.current.drafts).toEqual(mine));
      expect(held()).toContain('of A');

      auth.loggingOut = true;
      first.rerender();
      await act(async () => {
        await Promise.resolve();
      });
      expect(held()).not.toContain('of A');
      first.unmount();

      // The sign-out failed, or the member signed in again: a Home opened now
      // has nothing from before to show, and reads the drafts.
      auth.loggingOut = false;
      const before = requests.length;
      const second = renderHook(() => useHomeDrafts('en'), { wrapper: shared });
      expect(second.result.current.drafts).toBeUndefined();
      expect(second.result.current.isLoading).toBe(true);
      await waitFor(() => expect(second.result.current.drafts).toEqual(mine));
      expect(requests).toHaveLength(before + 1);
    });
  });
});
