// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Right after a sign-in: where the header sends the member, and which member
 * data it asks for first. The destination must be what it always was; only
 * the memberships list no longer competes with the profile when the redirect
 * does not read it.
 */

const env = vi.hoisted(() => ({
  auth: {
    isAuthenticated: false,
    isLoading: false,
    isLoggingIn: false,
    user: null as { id: string } | null,
  },
  me: {
    person: undefined as { slug: string } | null | undefined,
    isLoading: false,
    meError: undefined as Error | undefined,
  },
  memberships: {
    data: undefined as { spaces: { slug: string }[] } | undefined,
    isLoading: false,
    error: undefined as Error | undefined,
  },
  pathname: '/en/network',
  /** `urgent` of every call to the memberships hook, in order. */
  urgent: [] as boolean[],
  replaced: [] as string[],
  loggingInCleared: 0,
}));

const work = vi.hoisted(() => ({
  release: vi.fn(),
  reset: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: () => undefined,
    replace: (href: string) => {
      env.replaced.push(href);
    },
  }),
  useParams: () => ({ lang: 'en' }),
  usePathname: () => env.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme: () => undefined }),
}));
vi.mock('../../../common/member-intelligence-swr', () => ({
  useMemberIntelligence: (_extra?: unknown, config?: { urgent?: boolean }) => {
    env.urgent.push(Boolean(config?.urgent));
    return env.memberships;
  },
}));
vi.mock('../../../common/post-login-work', () => ({
  releasePostLoginWork: work.release,
  resetPostLoginWork: work.reset,
}));
vi.mock('../../../common/use-recent-space-owner', () => ({
  useRecentSpaceOwner: () => undefined,
}));
vi.mock('../button-profile', () => ({ ButtonProfile: () => null }));

import {
  markPendingLoginEntry,
  peekPendingLoginEntry,
  saveAuthReturnPath,
} from '@hypha-platform/authentication';
import { writeRecentSpaceSlugs } from '../../../common/recent-space-history';
import { reconcileRecentSpaceOwner } from '../../../common/app-navigation-session';
import type {
  ProfileUseAuthentication,
  ResolvePostAuthRedirectPathOrDefault,
  UseMe,
} from '../../hooks/types';
import { ConnectedButtonProfile } from '../button-profile.connected';

const MEMBER = 'did:privy:member-redirect';

const useAuthentication = (() => ({
  ...env.auth,
  login: () => undefined,
  logout: () => undefined,
  setLoggingIn: () => {
    env.loggingInCleared += 1;
  },
})) as unknown as ProfileUseAuthentication;
const useMe = (() => env.me) as unknown as UseMe;

/** Where a sign-in that came from a space goes back to: as the app resolves it. */
const resolveReturn: ResolvePostAuthRedirectPathOrDefault = () =>
  '/en/dho/garden/agreements';

const header = () => (
  <ConnectedButtonProfile
    useAuthentication={useAuthentication}
    useMe={useMe}
    newUserRedirectPath="/en/welcome"
    baseRedirectPath="/en/home"
    resolvePostAuthRedirectPathOrDefault={resolveReturn}
    navItems={[]}
  />
);

function signIn() {
  env.auth = {
    ...env.auth,
    isAuthenticated: true,
    user: { id: MEMBER },
  };
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.clearAllMocks();
  env.auth = {
    isAuthenticated: false,
    isLoading: false,
    isLoggingIn: false,
    user: null,
  };
  env.me = { person: undefined, isLoading: false, meError: undefined };
  env.memberships = { data: undefined, isLoading: false, error: undefined };
  env.pathname = '/en/network';
  env.urgent = [];
  env.replaced = [];
  env.loggingInCleared = 0;
});
afterEach(cleanup);

describe('sign-in from the nav button, nowhere to return to, no space remembered', () => {
  beforeEach(() => {
    markPendingLoginEntry();
  });

  it('asks for the memberships with the profile, and lands on the first membership', () => {
    const view = render(header());
    signIn();
    env.me = { person: undefined, isLoading: true, meError: undefined };
    env.memberships = { data: undefined, isLoading: true, error: undefined };
    view.rerender(header());
    // Before the profile has answered: the redirect will be decided from the
    // memberships, so they are not deferred.
    expect(env.urgent.at(-1)).toBe(true);
    expect(env.replaced).toEqual([]);

    env.me = { person: { slug: 'ada' }, isLoading: false, meError: undefined };
    view.rerender(header());
    // The profile alone does not decide it.
    expect(env.replaced).toEqual([]);
    expect(peekPendingLoginEntry()).toBe(true);

    env.memberships = {
      data: { spaces: [{ slug: 'garden' }, { slug: 'orchard' }] },
      isLoading: false,
      error: undefined,
    };
    view.rerender(header());
    expect(env.replaced).toEqual(['/en/dho/garden/overview']);
    expect(peekPendingLoginEntry()).toBe(false);
    expect(env.loggingInCleared).toBeGreaterThan(0);
  });

  it('lands on Network for a member of no space', () => {
    env.pathname = '/en/home';
    const view = render(header());
    signIn();
    env.me = { person: { slug: 'ada' }, isLoading: false, meError: undefined };
    env.memberships = {
      data: { spaces: [] },
      isLoading: false,
      error: undefined,
    };
    view.rerender(header());
    expect(env.replaced).toEqual(['/en/network']);
  });

  it('still decides when the memberships cannot be read', () => {
    env.pathname = '/en/home';
    const view = render(header());
    signIn();
    env.me = { person: { slug: 'ada' }, isLoading: false, meError: undefined };
    env.memberships = {
      data: undefined,
      isLoading: false,
      error: new Error('intelligence 500'),
    };
    view.rerender(header());
    expect(env.replaced).toEqual(['/en/network']);
  });
});

describe('sign-in whose redirect does not read the memberships', () => {
  it('returns to the space it came from without waiting for, or hurrying, the memberships', () => {
    markPendingLoginEntry();
    saveAuthReturnPath('/en/dho/garden/agreements', '');
    const view = render(header());
    signIn();
    env.me = { person: undefined, isLoading: true, meError: undefined };
    env.memberships = { data: undefined, isLoading: true, error: undefined };
    view.rerender(header());
    expect(env.urgent).not.toContain(true);

    env.me = { person: { slug: 'ada' }, isLoading: false, meError: undefined };
    view.rerender(header());
    // Memberships still loading: the destination is known without them.
    expect(env.replaced).toEqual(['/en/dho/garden/agreements']);
    expect(env.urgent).not.toContain(true);
    expect(peekPendingLoginEntry()).toBe(false);
  });

  it('reopens the remembered space without the memberships', () => {
    markPendingLoginEntry();
    reconcileRecentSpaceOwner(MEMBER);
    writeRecentSpaceSlugs(['orchard']);
    const view = render(header());
    signIn();
    env.me = { person: { slug: 'ada' }, isLoading: false, meError: undefined };
    env.memberships = { data: undefined, isLoading: true, error: undefined };
    view.rerender(header());

    expect(env.replaced).toEqual(['/en/dho/orchard/overview']);
    expect(env.urgent).not.toContain(true);
  });

  it('sends an account with no profile to sign-up, as before', () => {
    const view = render(header());
    signIn();
    env.me = { person: null, isLoading: false, meError: undefined };
    view.rerender(header());
    expect(env.replaced).toHaveLength(1);
    expect(env.replaced[0]).toContain('/profile/signup');
    expect(env.urgent).not.toContain(true);
  });

  it('does not redirect a restored session, and hurries nothing', () => {
    signIn();
    env.me = { person: { slug: 'ada' }, isLoading: false, meError: undefined };
    env.pathname = '/en/my-wallet';
    render(header());
    expect(env.replaced).toEqual([]);
    expect(env.urgent).not.toContain(true);
  });
});

describe('what waits for the profile after a sign-in', () => {
  it('is released when the profile has answered, not before', () => {
    const view = render(header());
    signIn();
    env.me = { person: undefined, isLoading: true, meError: undefined };
    view.rerender(header());
    expect(work.release).not.toHaveBeenCalled();

    env.me = { person: { slug: 'ada' }, isLoading: false, meError: undefined };
    view.rerender(header());
    expect(work.release).toHaveBeenCalled();
  });

  it('is not released on a profile error: the hold ends by its own timer', () => {
    const view = render(header());
    signIn();
    env.me = {
      person: undefined,
      isLoading: false,
      meError: new Error('me 500'),
    };
    view.rerender(header());
    expect(work.release).not.toHaveBeenCalled();
    expect(env.replaced).toEqual([]);
  });

  it('is held again for the next sign-in once the member signs out', () => {
    signIn();
    env.me = { person: { slug: 'ada' }, isLoading: false, meError: undefined };
    const view = render(header());
    work.reset.mockClear();

    env.auth = { ...env.auth, isAuthenticated: false, user: null };
    env.me = { person: undefined, isLoading: false, meError: undefined };
    view.rerender(header());
    expect(work.reset).toHaveBeenCalled();
  });
});
