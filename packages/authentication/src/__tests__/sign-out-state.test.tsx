// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const privy = vi.hoisted(() => ({
  authenticated: true,
  ready: true,
  userId: 'did:privy:member-a' as string | null,
  logout: (): Promise<void> => Promise.resolve(),
  push: (_path: string): void => undefined,
}));

vi.mock('@privy-io/react-auth', () => ({
  usePrivy: () => ({
    user: privy.userId ? { id: privy.userId, linkedAccounts: [] } : null,
    authenticated: privy.authenticated,
    ready: privy.ready,
    login: () => undefined,
    logout: () => privy.logout(),
    getAccessToken: async () => 'token',
    exportWallet: async () => undefined,
    isModalOpen: false,
  }),
  useWallets: () => ({ wallets: [] }),
}));
vi.mock('@privy-io/wagmi', () => ({
  useSetActiveWallet: () => ({ setActiveWallet: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: (path: string) => privy.push(path) }),
}));
vi.mock('@hypha-platform/evm', () => ({
  ReadOnlyEvmProvider: ({ children }: { children: unknown }) => children,
}));

import {
  SIGN_OUT_GIVE_UP_MS,
  isSigningOut,
  markSignOutEnded,
  markSignOutStarted,
  subscribeSigningOut,
} from '../sign-out-state';
import { useAuthentication } from '../use-authentication';

describe('a sign-out that has started', () => {
  beforeEach(() => {
    privy.authenticated = true;
    privy.ready = true;
    privy.userId = 'did:privy:member-a';
    privy.logout = () => Promise.resolve();
    privy.push = () => undefined;
  });
  afterEach(() => {
    cleanup();
    markSignOutEnded();
    vi.useRealTimers();
  });

  it('is known from the call on, while the session still reads as signed in', () => {
    // The session takes a while to end: it has not ended in this test.
    privy.logout = () => new Promise<void>(() => undefined);
    const pushed: string[] = [];
    privy.push = (path) => void pushed.push(path);
    const { result } = renderHook(() => useAuthentication());
    expect(result.current.isLoggingOut).toBe(false);

    act(() => {
      void result.current.logout();
    });
    expect(result.current.isLoggingOut).toBe(true);
    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.user?.id).toBe('did:privy:member-a');
    expect(pushed).toEqual(['/network']);
  });

  it('is known to every part of the page at once, not only to the one that signed out', () => {
    privy.logout = () => new Promise<void>(() => undefined);
    const menu = renderHook(() => useAuthentication());
    const home = renderHook(() => useAuthentication());
    const sidebar = renderHook(() => useAuthentication());

    act(() => {
      void menu.result.current.logout(false);
    });
    expect(home.result.current.isLoggingOut).toBe(true);
    expect(sidebar.result.current.isLoggingOut).toBe(true);
  });

  it('is over when the session has ended', async () => {
    const { result, rerender } = renderHook(() => useAuthentication());
    await act(async () => {
      await result.current.logout(false);
    });
    expect(result.current.isLoggingOut).toBe(true);

    privy.authenticated = false;
    privy.userId = null;
    rerender();
    expect(result.current.isLoggingOut).toBe(false);
    expect(result.current.isAuthenticated).toBe(false);
  });

  it('is undone when the sign-out fails: the member is still signed in', async () => {
    let fail: (cause: Error) => void = () => undefined;
    privy.logout = () =>
      new Promise<void>((_resolve, reject) => {
        fail = reject;
      });
    const { result } = renderHook(() => useAuthentication());
    act(() => {
      void result.current.logout(false);
    });
    expect(result.current.isLoggingOut).toBe(true);

    await act(async () => {
      fail(new Error('network down'));
    });
    expect(result.current.isLoggingOut).toBe(false);
    expect(result.current.isAuthenticated).toBe(true);
  });

  it('is given up when the session is still there long after', () => {
    vi.useFakeTimers();
    privy.logout = () => new Promise<void>(() => undefined);
    const { result } = renderHook(() => useAuthentication());
    act(() => {
      void result.current.logout(false);
    });
    act(() => {
      vi.advanceTimersByTime(SIGN_OUT_GIVE_UP_MS - 1);
    });
    expect(result.current.isLoggingOut).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.isLoggingOut).toBe(false);
  });

  it('does not start when nobody is signed in', () => {
    privy.authenticated = false;
    privy.userId = null;
    let ended = 0;
    privy.logout = async () => {
      ended += 1;
    };
    const { result } = renderHook(() => useAuthentication());
    act(() => {
      void result.current.logout(false);
    });
    expect(result.current.isLoggingOut).toBe(false);
    // The session is still told to end, as before.
    expect(ended).toBe(1);
  });

  it('tells its listeners once per change', () => {
    const heard: boolean[] = [];
    const stop = subscribeSigningOut(() => heard.push(isSigningOut()));
    markSignOutStarted();
    markSignOutStarted();
    markSignOutEnded();
    markSignOutEnded();
    stop();
    markSignOutStarted();
    expect(heard).toEqual([true, false]);
  });
});
