// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const A = 'did:privy:account-a';
const B = 'did:privy:account-b';
const TOKEN = { [A]: 'token-of-a', [B]: 'token-of-b' } as Record<
  string,
  string
>;

const auth = vi.hoisted(() => ({
  userId: null as string | null,
  isLoading: false,
  isLoginSettling: undefined as boolean | undefined,
  getAccessToken: (): Promise<string | null> => Promise.resolve(null),
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    getAccessToken: () => auth.getAccessToken(),
    user: auth.userId ? { id: auth.userId } : null,
    isAuthenticated: Boolean(auth.userId),
    isLoading: auth.isLoading,
    isLoginSettling: auth.isLoginSettling,
  }),
}));

import { useJwt } from '../useJwt';

function wrapper({ children }: { children: React.ReactNode }) {
  return (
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
}

/** Every render: who was signed in, and the token the hook gave them. */
type Seen = { userId: string | null; jwt: string | undefined };

function mount() {
  const seen: Seen[] = [];
  const view = renderHook(
    () => {
      const value = useJwt();
      seen.push({ userId: auth.userId, jwt: value.jwt });
      return value;
    },
    { wrapper },
  );
  return { ...view, seen };
}

/** No render gave an account the token of another one. */
function expectNoTokenOfAnother(seen: Seen[]) {
  for (const { userId, jwt } of seen) {
    if (userId && jwt !== undefined) expect(jwt).toBe(TOKEN[userId]);
  }
}

/** The session answers with the token of whoever is signed in when asked. */
const sessionToken = () => Promise.resolve(TOKEN[auth.userId ?? ''] ?? null);

describe('useJwt', () => {
  beforeEach(() => {
    auth.userId = A;
    auth.isLoading = false;
    auth.isLoginSettling = undefined;
    auth.getAccessToken = sessionToken;
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('gives the signed-in account its token', async () => {
    const { result } = mount();
    expect(result.current.jwt).toBeUndefined();
    expect(result.current.isLoadingJwt).toBe(true);
    await waitFor(() => expect(result.current.jwt).toBe(TOKEN[A]));
    expect(result.current.isLoadingJwt).toBe(false);
  });

  it("never gives the next account the token of the one before, while the next one's is fetched", async () => {
    const { result, rerender, seen } = mount();
    await waitFor(() => expect(result.current.jwt).toBe(TOKEN[A]));

    // A direct switch: the hook stays mounted, and B's token takes a while.
    let release: (token: string) => void = () => undefined;
    auth.getAccessToken = () =>
      new Promise<string>((resolve) => {
        release = resolve;
      });
    auth.userId = B;
    const switchedAt = seen.length;
    rerender();
    expect(result.current.jwt).toBeUndefined();
    expect(result.current.isLoadingJwt).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.jwt).toBeUndefined();

    await act(async () => {
      release(TOKEN[B]!);
    });
    await waitFor(() => expect(result.current.jwt).toBe(TOKEN[B]));
    expect(result.current.isLoadingJwt).toBe(false);

    const after = seen.slice(switchedAt);
    expect(after.length).toBeGreaterThan(1);
    expect(after.map((render) => render.jwt)).not.toContain(TOKEN[A]);
    expectNoTokenOfAnother(seen);
  });

  it('gives the next account no token when its own cannot be fetched', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result, rerender, seen } = mount();
    await waitFor(() => expect(result.current.jwt).toBe(TOKEN[A]));

    const failed = vi.fn(() => Promise.reject(new Error('session down')));
    auth.getAccessToken = failed;
    auth.userId = B;
    const switchedAt = seen.length;
    rerender();
    await waitFor(() => expect(failed).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.jwt).toBeUndefined();
    expect(seen.slice(switchedAt).map((render) => render.jwt)).not.toContain(
      TOKEN[A],
    );
    expectNoTokenOfAnother(seen);
  });

  it('keeps the token while the session is briefly loading, for the same account', async () => {
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.jwt).toBe(TOKEN[A]));

    auth.isLoading = true;
    auth.userId = null;
    rerender();
    expect(result.current.jwt).toBe(TOKEN[A]);

    auth.isLoading = false;
    auth.userId = A;
    rerender();
    expect(result.current.jwt).toBe(TOKEN[A]);
  });

  it('drops the kept token when the session comes back as another account', async () => {
    const { result, rerender, seen } = mount();
    await waitFor(() => expect(result.current.jwt).toBe(TOKEN[A]));

    auth.isLoading = true;
    auth.userId = null;
    rerender();

    let release: (token: string) => void = () => undefined;
    auth.getAccessToken = () =>
      new Promise<string>((resolve) => {
        release = resolve;
      });
    auth.isLoading = false;
    auth.userId = B;
    rerender();
    expect(result.current.jwt).toBeUndefined();

    // A second spell of loading before B's token came: A's is not back.
    auth.isLoading = true;
    auth.userId = null;
    rerender();
    expect(result.current.jwt).toBeUndefined();

    auth.isLoading = false;
    auth.userId = B;
    rerender();
    expect(result.current.jwt).toBeUndefined();
    await act(async () => {
      release(TOKEN[B]!);
    });
    await waitFor(() => expect(result.current.jwt).toBe(TOKEN[B]));
    expectNoTokenOfAnother(seen);
  });

  it('gives no token once nobody is signed in', async () => {
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.jwt).toBe(TOKEN[A]));

    auth.userId = null;
    rerender();
    expect(result.current.jwt).toBeUndefined();
    expect(result.current.isLoadingJwt).toBe(false);
  });

  it('waits for the sign-in modal to close before it asks for the token', async () => {
    const asked = vi.fn(sessionToken);
    auth.getAccessToken = asked;
    auth.isLoginSettling = true;
    const { result, rerender } = mount();

    // Still loading for callers, and nothing was requested.
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.jwt).toBeUndefined();
    expect(result.current.isLoadingJwt).toBe(true);
    expect(asked).not.toHaveBeenCalled();

    auth.isLoginSettling = false;
    rerender();
    await waitFor(() => expect(result.current.jwt).toBe(TOKEN[A]));
    expect(result.current.isLoadingJwt).toBe(false);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('asks for the token at once when no sign-in is settling', async () => {
    // `isLoginSettling` absent: a session restored on page load.
    const asked = vi.fn(sessionToken);
    auth.getAccessToken = asked;
    const { result } = mount();
    await waitFor(() => expect(result.current.jwt).toBe(TOKEN[A]));
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('gives an account its own token again when it signs back in', async () => {
    const { result, rerender, seen } = mount();
    await waitFor(() => expect(result.current.jwt).toBe(TOKEN[A]));
    auth.userId = B;
    rerender();
    await waitFor(() => expect(result.current.jwt).toBe(TOKEN[B]));
    auth.userId = A;
    rerender();
    await waitFor(() => expect(result.current.jwt).toBe(TOKEN[A]));
    expectNoTokenOfAnother(seen);
  });
});
