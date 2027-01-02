// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The layout shows two profile buttons (mobile and desktop header). The
 * post-login redirect and profile effects run once, in `PostLoginController`,
 * not once per button; where they send the member is unchanged.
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
  peekAuthReturnPath,
  peekPendingLoginEntry,
  saveAuthReturnPath,
} from '@hypha-platform/authentication';
import type {
  ProfileUseAuthentication,
  ResolvePostAuthRedirectPathOrDefault,
  UseMe,
} from '../../hooks/types';
import {
  ConnectedButtonProfile,
  PostLoginController,
} from '../button-profile.connected';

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

const shared = {
  useAuthentication,
  useMe,
  newUserRedirectPath: '/en/welcome',
  baseRedirectPath: '/en/home',
  resolvePostAuthRedirectPathOrDefault: resolveReturn,
};

/** As the layout mounts them: one controller, two buttons that leave it to it. */
const layoutHeader = () => (
  <>
    <ConnectedButtonProfile
      {...shared}
      navItems={[]}
      runPostLoginEffects={false}
      compact
    />
    <PostLoginController {...shared} />
    <ConnectedButtonProfile
      {...shared}
      navItems={[]}
      runPostLoginEffects={false}
    />
  </>
);

/** As it was: each button runs the effects itself. */
const twoSelfRunningButtons = () => (
  <>
    <ConnectedButtonProfile {...shared} navItems={[]} compact />
    <ConnectedButtonProfile {...shared} navItems={[]} />
  </>
);

const buttonsOnly = () => (
  <>
    <ConnectedButtonProfile
      {...shared}
      navItems={[]}
      runPostLoginEffects={false}
      compact
    />
    <ConnectedButtonProfile
      {...shared}
      navItems={[]}
      runPostLoginEffects={false}
    />
  </>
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

function signedInMemberOfGarden() {
  signIn();
  env.me = { person: { slug: 'ada' }, isLoading: false, meError: undefined };
  env.memberships = {
    data: { spaces: [{ slug: 'garden' }, { slug: 'orchard' }] },
    isLoading: false,
    error: undefined,
  };
}

describe('post-login effects with two header buttons', () => {
  it('redirects once, to the same place, when the controller runs them', () => {
    markPendingLoginEntry();
    const view = render(layoutHeader());
    signedInMemberOfGarden();
    view.rerender(layoutHeader());

    expect(env.replaced).toEqual(['/en/dho/garden/overview']);
    expect(peekPendingLoginEntry()).toBe(false);
    expect(env.loggingInCleared).toBe(1);
    expect(work.release).toHaveBeenCalled();
  });

  it('asks for the memberships from one place only', () => {
    markPendingLoginEntry();
    const view = render(layoutHeader());
    const before = env.urgent.length;
    view.rerender(layoutHeader());
    // One call to the memberships hook per render: the controller's.
    expect(env.urgent.length - before).toBe(1);
  });

  it('the buttons alone run none of them', () => {
    markPendingLoginEntry();
    const view = render(buttonsOnly());
    signedInMemberOfGarden();
    view.rerender(buttonsOnly());

    expect(env.replaced).toEqual([]);
    expect(env.urgent).toEqual([]);
    expect(work.release).not.toHaveBeenCalled();
    expect(work.reset).not.toHaveBeenCalled();
    expect(peekPendingLoginEntry()).toBe(true);
  });

  it('a button still runs them itself by default, to the same destination', () => {
    markPendingLoginEntry();
    const view = render(twoSelfRunningButtons());
    signedInMemberOfGarden();
    view.rerender(twoSelfRunningButtons());

    expect(env.replaced.length).toBeGreaterThan(0);
    expect(new Set(env.replaced)).toEqual(new Set(['/en/dho/garden/overview']));
  });

  it('sends someone with no profile to the welcome flow once, keeping the return path', () => {
    env.pathname = '/en/dho/garden/agreements';
    const view = render(layoutHeader());
    signIn();
    env.me = { person: null, isLoading: false, meError: undefined };
    view.rerender(layoutHeader());

    expect(env.replaced).toHaveLength(1);
    expect(env.replaced[0]).toContain('/profile/signup');
    expect(peekAuthReturnPath()).toBe('/en/dho/garden/agreements');
  });

  it('returns to the space the sign-in came from, once', () => {
    markPendingLoginEntry();
    saveAuthReturnPath('/en/dho/garden/agreements', '');
    const view = render(layoutHeader());
    signIn();
    env.me = { person: { slug: 'ada' }, isLoading: false, meError: undefined };
    view.rerender(layoutHeader());

    expect(env.replaced).toEqual(['/en/dho/garden/agreements']);
  });

  it('does nothing while the profile request failed', () => {
    markPendingLoginEntry();
    const view = render(layoutHeader());
    signIn();
    env.me = {
      person: undefined,
      isLoading: false,
      meError: new Error('me 500'),
    };
    view.rerender(layoutHeader());

    expect(env.replaced).toEqual([]);
    expect(work.release).not.toHaveBeenCalled();
  });

  it('holds the deferred member data again on sign-out, from the controller', () => {
    render(layoutHeader());
    expect(work.reset).toHaveBeenCalledTimes(1);
  });
});
