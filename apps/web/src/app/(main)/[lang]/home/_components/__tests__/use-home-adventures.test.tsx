// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  memberId: 'did:privy:member-a' as string | null,
  jwt: 'token-a' as string | null,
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

import { useHomeAdventureDirectory } from '../use-home-adventures';
import { homeQuest } from './home-test-utils';

type Request = { path: string; token: string | null };

function server(answer: (request: Request) => Response | Promise<Response>) {
  const requests: Request[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown, init?: RequestInit) => {
      const request = {
        path: String(input),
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

/** One cache for the whole test, as the pages of the app share one. */
function sharedCache() {
  const cache = new Map<string, { data?: unknown }>();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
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
  return { wrapper };
}

const directoryOf = (name: string) => ({
  quests: [homeQuest({ name })],
  milestones: [],
  tasks: [],
  failed: [],
});

describe('useHomeAdventureDirectory', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    auth.memberId = 'did:privy:member-a';
    auth.jwt = 'token-a';
    auth.loggingOut = false;
  });

  it('asks nothing until it is needed', async () => {
    const requests = server(() => Response.json(directoryOf('Quest of A')));
    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useHomeAdventureDirectory({ enabled }),
      { wrapper: sharedCache().wrapper, initialProps: { enabled: false } },
    );
    expect(result.current.directory).toBeUndefined();
    expect(requests).toHaveLength(0);

    rerender({ enabled: true });
    await waitFor(() =>
      expect(result.current.directory).toEqual(directoryOf('Quest of A')),
    );
    expect(requests).toEqual([
      // Whose lists they are is the token's to say: the request names nobody.
      { path: '/api/v1/people/me/home/adventures', token: 'Bearer token-a' },
    ]);
  });

  it('gives the error when the lists could not be read, and reads again on retry', async () => {
    let fail = true;
    const requests = server(() =>
      fail
        ? new Response('{}', { status: 500 })
        : Response.json(directoryOf('Quest of A')),
    );
    const { result } = renderHook(
      () => useHomeAdventureDirectory({ enabled: true }),
      { wrapper: sharedCache().wrapper },
    );
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.directory).toBeUndefined();

    fail = false;
    act(() => result.current.retry());
    await waitFor(() =>
      expect(result.current.directory).toEqual(directoryOf('Quest of A')),
    );
    expect(result.current.error).toBeUndefined();
    expect(requests).toHaveLength(2);
  });

  it("never gives one member's lists to the member who signs in after them", async () => {
    const pending: Array<(response: Response) => void> = [];
    const requests = server(({ token }) =>
      token === 'Bearer token-a'
        ? Response.json(directoryOf('Quest of A'))
        : new Promise<Response>((resolve) => pending.push(resolve)),
    );
    const { result, rerender } = renderHook(
      () => useHomeAdventureDirectory({ enabled: true }),
      { wrapper: sharedCache().wrapper },
    );
    await waitFor(() =>
      expect(result.current.directory).toEqual(directoryOf('Quest of A')),
    );

    // Member B signs in, in the same tab, and B's answer is still on its way.
    auth.memberId = 'did:privy:member-b';
    auth.jwt = 'token-b';
    rerender();
    expect(result.current.directory).toBeUndefined();
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]?.token).toBe('Bearer token-b');
    expect(result.current.directory).toBeUndefined();

    await act(async () => {
      pending[0]?.(Response.json(directoryOf('Quest of B')));
    });
    await waitFor(() =>
      expect(result.current.directory).toEqual(directoryOf('Quest of B')),
    );
  });

  it('stops giving the lists the moment a sign-out starts', async () => {
    server(() => Response.json(directoryOf('Quest of A')));
    const { result, rerender } = renderHook(
      () => useHomeAdventureDirectory({ enabled: true }),
      { wrapper: sharedCache().wrapper },
    );
    await waitFor(() => expect(result.current.directory).toBeTruthy());

    auth.loggingOut = true;
    rerender();
    expect(result.current.directory).toBeUndefined();
  });
});
