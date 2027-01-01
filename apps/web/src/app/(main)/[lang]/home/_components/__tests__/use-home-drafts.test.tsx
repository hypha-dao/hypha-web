// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  memberId: 'did:privy:sentinel-member' as string | null,
  jwt: 'sentinel-token-987654321' as string | null,
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    isAuthenticated: Boolean(auth.memberId),
    isLoading: false,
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

describe('useHomeDrafts', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    auth.memberId = 'did:privy:sentinel-member';
    auth.jwt = 'sentinel-token-987654321';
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
});
