// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { homeFeed } from './home-test-utils';

/**
 * The Home gate through a sign-out, with the real feed hook and the real
 * phase rules: what Home is from the moment Logout is pressed, before the
 * session has ended.
 */

const auth = vi.hoisted(() => ({
  memberId: 'did:privy:sentinel-member' as string | null,
  jwt: 'sentinel-token-987654321' as string | null,
  /** A sign-out has started; the session has not ended yet. */
  loggingOut: false,
}));

vi.mock('next/dynamic', () => ({ default: () => () => null }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));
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
    person: auth.memberId
      ? {
          name: 'Member A',
          nickname: null,
          slug: 'member-a',
          sub: auth.memberId,
        }
      : null,
    isLoading: false,
    meError: null,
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

const feedOfA = homeFeed({
  person: { id: 11, slug: 'member-a', name: 'Member A', nickname: null },
});

describe('Home through a sign-out', () => {
  let asked: number;

  beforeEach(() => {
    auth.memberId = 'did:privy:sentinel-member';
    auth.jwt = 'sentinel-token-987654321';
    auth.loggingOut = false;
    asked = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        asked += 1;
        return Response.json(feedOfA);
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** The gate, and what every one of its renders gave. */
  function mount() {
    const seen: Array<{ phase: string; feed: boolean }> = [];
    const view = renderHook(
      () => {
        const gate = useHomeGate('en');
        seen.push({ phase: gate.phase, feed: gate.feed !== null });
        return gate;
      },
      { wrapper },
    );
    return { ...view, seen };
  }

  it('is the signed-out Home from the moment the sign-out starts, with no feed, though the session is still there', async () => {
    const { result, rerender, seen } = mount();
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    expect(result.current.feed?.person.name).toBe('Member A');
    const before = asked;

    // Logout in the profile menu: still authenticated, still with a token.
    auth.loggingOut = true;
    const startedAt = seen.length;
    rerender();
    expect(result.current.phase).toBe('signed-out');
    expect(result.current.feed).toBeNull();
    await act(async () => {
      await Promise.resolve();
    });

    // The session has ended.
    auth.memberId = null;
    auth.jwt = null;
    auth.loggingOut = false;
    rerender();
    expect(result.current.phase).toBe('signed-out');
    expect(result.current.feed).toBeNull();

    // Not one render in between showed the member's Home, or waited for it.
    expect(seen.slice(startedAt)).toEqual(
      seen.slice(startedAt).map(() => ({ phase: 'signed-out', feed: false })),
    );
    expect(seen.length - startedAt).toBeGreaterThan(1);
    expect(asked).toBe(before);
  });

  it("is the member's Home again when the sign-out fails", async () => {
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.phase).toBe('ready'));

    auth.loggingOut = true;
    rerender();
    expect(result.current.phase).toBe('signed-out');
    await act(async () => {
      await Promise.resolve();
    });

    auth.loggingOut = false;
    rerender();
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    expect(result.current.feed?.person.name).toBe('Member A');
  });
});
