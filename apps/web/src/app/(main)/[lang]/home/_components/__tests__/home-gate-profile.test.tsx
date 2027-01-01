// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { homeFeed } from './home-test-utils';

/**
 * The Home gate when `/me` answers "no profile", with the real feed hook and
 * the real phase rules. That answer is a new person's, and also what a read
 * that went wrong on the way looks like: only the first may go to sign-up.
 */

type Profile = { name: string; slug: string; sub?: string };

const MEMBER_A = 'did:privy:member-a';
const MEMBER_B = 'did:privy:member-b';

const auth = vi.hoisted(() => ({
  memberId: 'did:privy:member-a' as string | null,
  jwt: 'token-a' as string | null,
  loggingOut: false,
  /** What `/me` gives: a profile, null for none, undefined while it loads. */
  person: undefined as Profile | null | undefined,
  replace: vi.fn(),
}));

vi.mock('next/dynamic', () => ({ default: () => () => null }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: auth.replace }),
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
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
vi.mock('@hypha-platform/core/use-me', () => ({
  useMe: () => ({
    person: auth.person,
    isLoading: auth.person === undefined,
    meError: undefined,
    revalidate: vi.fn(),
  }),
}));
vi.mock('@hypha-platform/epics', () => ({
  resolveSpaceDisplayLogoUrl: () => null,
}));
vi.mock('@hypha-platform/epics/boot-hold', () => ({
  useBootHold: () => undefined,
}));
vi.mock('@hypha-platform/epics/member-home-people', () => ({
  MemberHomePeople: () => null,
}));
vi.mock('@hypha-platform/epics/member-home-person-actions', () => ({
  useMemberHomePersonActions: () => ({
    chat: { register: () => undefined, invoke: async () => false },
    call: { register: () => undefined, invoke: async () => false },
    video: { register: () => undefined, invoke: async () => false },
    reach: {
      chat: async () => false,
      call: async () => false,
      video: async () => false,
    },
  }),
}));
vi.mock('@hypha-platform/epics/user-space-state', () => ({
  UserSpaceState: { NOT_LOGGED_IN: 'NOT_LOGGED_IN' },
}));
vi.mock('@hypha-platform/ui', () => ({
  Button: (props: React.ComponentProps<'button'>) => <button {...props} />,
  Container: (props: React.ComponentProps<'div'>) => <div {...props} />,
  Heading: (props: React.ComponentProps<'h1'>) => <h1 {...props} />,
}));

import { useHomeGate } from '../home-shell';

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

const profileOfA: Profile = {
  name: 'Member A',
  slug: 'member-a',
  sub: MEMBER_A,
};
const feedOfA = homeFeed({
  person: { id: 11, slug: 'member-a', name: 'Member A', nickname: null },
});

function signIn(memberId: string, jwt: string) {
  auth.memberId = memberId;
  auth.jwt = jwt;
  auth.loggingOut = false;
}

describe('Home when /me answers with no profile', () => {
  beforeEach(() => {
    signIn(MEMBER_A, 'token-a');
    auth.person = profileOfA;
    auth.replace.mockReset();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: unknown, init?: RequestInit) =>
        (init?.headers as Record<string, string> | undefined)?.Authorization ===
        'Bearer token-a'
          ? Response.json(feedOfA)
          : new Response('{}', { status: 404 }),
      ),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** The gate, and the phase of every one of its renders. */
  function mount() {
    const phases: string[] = [];
    const view = renderHook(
      () => {
        const gate = useHomeGate('en');
        phases.push(gate.phase);
        return gate;
      },
      { wrapper },
    );
    return { ...view, phases };
  }

  it('sends a new person, who has no profile, to sign-up', async () => {
    signIn(MEMBER_B, 'token-b');
    auth.person = null;
    const { result } = mount();

    expect(result.current.phase).toBe('signup');
    await waitFor(() =>
      expect(auth.replace).toHaveBeenCalledWith('/en/profile/signup'),
    );
  });

  it('keeps a member on Home when /me loses their profile after it was read', async () => {
    const { result, rerender, phases } = mount();
    await waitFor(() => expect(result.current.phase).toBe('ready'));

    // A refresh of `/me` fails on the way and answers 404: no profile.
    auth.person = null;
    const lostAt = phases.length;
    rerender();
    expect(result.current.phase).toBe('ready');
    expect(result.current.feed?.person.name).toBe('Member A');
    expect(result.current.greetingName).toBe('Member A');

    // The next refresh reads it again.
    auth.person = profileOfA;
    rerender();
    expect(result.current.phase).toBe('ready');

    expect(phases.slice(lostAt)).toEqual(
      phases.slice(lostAt).map(() => 'ready'),
    );
    expect(auth.replace).not.toHaveBeenCalled();
  });

  it('sends another account with no profile to sign-up, whatever was read for the one before', async () => {
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.phase).toBe('ready'));

    // B signs in here. For a moment `/me` still holds the profile of A.
    signIn(MEMBER_B, 'token-b');
    rerender();
    expect(auth.replace).not.toHaveBeenCalled();

    // `/me` answers for B: no profile.
    auth.person = null;
    rerender();
    expect(result.current.phase).toBe('signup');
    await waitFor(() =>
      expect(auth.replace).toHaveBeenCalledWith('/en/profile/signup'),
    );
  });

  it('knows nothing of the profile after a sign-out', async () => {
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.phase).toBe('ready'));

    auth.memberId = null;
    auth.jwt = null;
    auth.person = undefined;
    rerender();
    expect(result.current.phase).toBe('signed-out');

    // The same identity signs in again, and `/me` says it has no profile.
    signIn(MEMBER_A, 'token-a');
    auth.person = null;
    rerender();
    expect(result.current.phase).toBe('signup');
  });

  it('does not count a profile that does not name the signed-in identity', async () => {
    auth.person = { name: 'Member A', slug: 'member-a' };
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.phase).toBe('ready'));

    auth.person = null;
    rerender();
    expect(result.current.phase).toBe('signup');
  });
});
