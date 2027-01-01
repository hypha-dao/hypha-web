// @vitest-environment jsdom
import { useEffect, useState } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Logout in the profile menu. The sign-in service ends the session only after
 * a round trip (0.4 to 1.2 seconds in the QA recordings), and until then the
 * session reads as signed in. The header followed the session, so the avatar
 * of the member who had clicked Logout stayed that long. Here the session does
 * not end until the test says so: what is on the page right after the click is
 * what the member sees during that wait.
 */

const privy = vi.hoisted(() => ({
  authenticated: true,
  ready: true,
  userId: 'did:privy:member-a' as string | null,
  logout: (): Promise<void> => new Promise<void>(() => undefined),
  logoutCalls: 0,
  pathname: '/en/home',
}));

// The session as `useAuthentication` reads it from the sign-in service, with
// the real sign-out signal: started at the call, ended when the session has
// ended or the sign-out failed. (The hook itself is tested with the signal,
// in the authentication package.)
vi.mock('@hypha-platform/authentication', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@hypha-platform/authentication')
  >();
  const React = await import('react');
  return {
    ...actual,
    useAuthentication: () => {
      const isLoggingOut = actual.useIsSigningOut();
      const { authenticated, ready, userId } = privy;
      React.useEffect(() => {
        if (ready && !authenticated) actual.markSignOutEnded();
      }, [authenticated, ready]);
      return {
        isAuthenticated: authenticated,
        isLoading: !ready,
        isLoggingOut,
        user:
          authenticated && userId
            ? {
                id: userId,
                wallet: {
                  address: `0x${userId.endsWith('a') ? 'AAAA' : 'BBBB'}`,
                },
              }
            : null,
        login: () => undefined,
        logout: () => {
          if (authenticated) actual.markSignOutStarted();
          privy.logoutCalls += 1;
          void privy.logout().catch(() => actual.markSignOutEnded());
        },
        isLoggingIn: false,
        setLoggingIn: () => undefined,
      };
    },
  };
});
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  useParams: () => ({ lang: 'en' }),
  usePathname: () => privy.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme: () => undefined }),
}));
vi.mock('../../../common/member-intelligence-swr', () => ({
  useMemberIntelligence: () => ({ data: { spaces: [] }, isLoading: false }),
}));
// The header as the real one draws it from these props: the avatar and the
// profile menu when connected, a spinner while the session is being read,
// the sign-in button otherwise.
vi.mock('../button-profile', () => ({
  ButtonProfile: (props: {
    isConnected: boolean;
    isAuthLoading?: boolean;
    person?: { nickname?: string };
    address?: string;
    onLogout: () => void;
  }) => (
    <header data-testid="header">
      {props.isConnected ? (
        <>
          <span data-testid="avatar">{props.person?.nickname}</span>
          <button type="button" onClick={props.onLogout}>
            Logout
          </button>
        </>
      ) : props.isAuthLoading ? (
        <span role="status">loading</span>
      ) : (
        <button type="button">Sign in</button>
      )}
      <span data-testid="person">{props.person?.nickname ?? ''}</span>
      <span data-testid="address">{props.address ?? ''}</span>
    </header>
  ),
}));

import {
  markSignOutEnded,
  useAuthentication,
} from '@hypha-platform/authentication';

import { reconcileRecentSpaceOwner } from '../../../common/app-navigation-session';
import {
  readRecentSpaceSlugs,
  setRecentSpaceOwner,
  subscribeRecentSpaceSlugs,
  writeRecentSpaceSlugs,
} from '../../../common/recent-space-history';
import { RecentSpaceHistoryTracker } from '../../../common/recent-space-history-tracker';
import type { ProfileUseAuthentication, UseMe } from '../../hooks/types';
import { ConnectedButtonProfile } from '../button-profile.connected';

const A = 'did:privy:member-a';
const B = 'did:privy:member-b';
const SPACES_OF_A = ['vault-test', 'space-q', 'clean-space-b'];
const SPACES_OF_B = ['a-space-of-b'];

/** The profile of whoever the session says is signed in, as `/me` gives it. */
const useMe = (() => ({
  person:
    privy.authenticated && privy.userId
      ? { nickname: privy.userId === A ? 'vladhram' : 'groktest', slug: 'me' }
      : undefined,
  isLoading: false,
})) as unknown as UseMe;

/** The shortcuts in the left menu. */
function Shortcuts() {
  const [slugs, setSlugs] = useState(() => readRecentSpaceSlugs());
  useEffect(() => subscribeRecentSpaceSlugs(setSlugs), []);
  return <ul data-testid="shortcuts">{slugs.join(' ')}</ul>;
}

function Page() {
  return (
    <>
      <ConnectedButtonProfile
        useAuthentication={
          useAuthentication as unknown as ProfileUseAuthentication
        }
        useMe={useMe}
        newUserRedirectPath="/en/profile/signup"
        baseRedirectPath="/en/home"
        resolvePostAuthRedirectPathOrDefault={() => '/en/home'}
        navItems={[]}
      />
      <Shortcuts />
      <RecentSpaceHistoryTracker />
    </>
  );
}

const shortcuts = () => screen.getByTestId('shortcuts').textContent;
const person = () => screen.getByTestId('person').textContent;
const address = () => screen.getByTestId('address').textContent;

function clickLogout() {
  fireEvent.click(screen.getByRole('button', { name: 'Logout' }));
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  privy.authenticated = true;
  privy.ready = true;
  privy.userId = A;
  privy.logout = () => new Promise<void>(() => undefined);
  privy.logoutCalls = 0;
  privy.pathname = '/en/home';
  // What each account has in this browser from before.
  reconcileRecentSpaceOwner(B);
  writeRecentSpaceSlugs(SPACES_OF_B);
  reconcileRecentSpaceOwner(A);
  writeRecentSpaceSlugs(SPACES_OF_A);
  setRecentSpaceOwner(null);
});
afterEach(() => {
  cleanup();
  markSignOutEnded();
});

describe('Logout in the profile menu', () => {
  it('takes the avatar, the profile and the shortcuts away at the click, before the session has ended', () => {
    render(<Page />);
    expect(screen.getByTestId('avatar').textContent).toBe('vladhram');
    expect(address()).toBe('0xAAAA');
    expect(shortcuts()).toBe(SPACES_OF_A.join(' '));

    clickLogout();

    // The session has been asked to end, and has not: it still reads as A's.
    expect(privy.logoutCalls).toBe(1);
    expect(privy.authenticated).toBe(true);
    // The header is already not A's: no avatar, no name, no wallet.
    expect(screen.queryByTestId('avatar')).toBeNull();
    expect(person()).toBe('');
    expect(address()).toBe('');
    // Not the sign-in button yet either: the session is still ending.
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(screen.getByRole('status')).toBeTruthy();
    // And the shortcuts are gone in the same update.
    expect(shortcuts()).toBe('');
  });

  it('shows the sign-in button when the session has ended, and the next account its own', () => {
    const view = render(<Page />);
    clickLogout();

    // The session has ended.
    privy.authenticated = false;
    privy.userId = null;
    view.rerender(<Page />);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(person()).toBe('');
    expect(shortcuts()).toBe('');

    // B signs in, with no reload: B's avatar and B's shortcuts.
    privy.authenticated = true;
    privy.userId = B;
    view.rerender(<Page />);
    expect(screen.getByTestId('avatar').textContent).toBe('groktest');
    expect(address()).toBe('0xBBBB');
    expect(shortcuts()).toBe(SPACES_OF_B.join(' '));

    // B signs out and A signs in again: A's own are back.
    clickLogout();
    expect(screen.queryByTestId('avatar')).toBeNull();
    expect(shortcuts()).toBe('');
    privy.authenticated = false;
    privy.userId = null;
    view.rerender(<Page />);
    privy.authenticated = true;
    privy.userId = A;
    view.rerender(<Page />);
    expect(screen.getByTestId('avatar').textContent).toBe('vladhram');
    expect(shortcuts()).toBe(SPACES_OF_A.join(' '));
  });

  it('puts everything back when the sign-out fails', async () => {
    let fail: (cause: Error) => void = () => undefined;
    privy.logout = () =>
      new Promise<void>((_resolve, reject) => {
        fail = reject;
      });
    render(<Page />);
    clickLogout();
    expect(screen.queryByTestId('avatar')).toBeNull();
    expect(shortcuts()).toBe('');

    await act(async () => {
      fail(new Error('the sign-in service did not answer'));
    });
    expect(screen.getByTestId('avatar').textContent).toBe('vladhram');
    expect(address()).toBe('0xAAAA');
    expect(shortcuts()).toBe(SPACES_OF_A.join(' '));
  });
});
