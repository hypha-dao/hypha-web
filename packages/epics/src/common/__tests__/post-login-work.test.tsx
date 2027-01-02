// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Member data that waits for the profile after a sign-in: the memberships
 * list (unless the caller is waiting for it) and the "connect your agent"
 * answer. A restored session waits for nothing.
 */

const session = vi.hoisted(() => ({
  jwt: 'token-sentinel' as string | undefined,
  isPostLoginHold: false,
}));

vi.mock('@hypha-platform/core/use-jwt', () => ({
  useJwt: () => ({
    jwt: session.jwt,
    isLoadingJwt: false,
    isPostLoginHold: session.isPostLoginHold,
  }),
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    isAuthenticated: true,
    user: { id: 'did:privy:member-held' },
  }),
}));
vi.mock('../use-after-idle', () => ({
  useEnergyGatedSWRKey: <T,>(key: T) => key,
  useEnergyOverviewIdleGate: () => true,
}));

import { useConnectAgentAvailability } from '../../connect-agent/use-connect-agent-availability';
import {
  MEMBER_INTELLIGENCE_PATH,
  useMemberIntelligence,
} from '../member-intelligence-swr';
import {
  releasePostLoginWork,
  resetPostLoginWork,
  usePostLoginWorkHeld,
} from '../post-login-work';

const CONNECT_AGENT = '/api/v1/people/me/connect-agent';
const MEMBERSHIPS = { spaces: [{ slug: 'garden' }] };
const AGENT = {
  available: true,
  mcpUrl: 'https://mcp.example/mcp',
  authUrl: 'https://auth.example/authorize',
};

const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>();
const asked = (path: string) =>
  fetchMock.mock.calls.filter(([url]) => url === path).length;

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    {children}
  </SWRConfig>
);

const tick = () =>
  act(async () => {
    await Promise.resolve();
  });

beforeEach(() => {
  session.jwt = 'token-sentinel';
  session.isPostLoginHold = false;
  resetPostLoginWork();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url) =>
    Response.json(url === CONNECT_AGENT ? AGENT : MEMBERSHIPS),
  );
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetPostLoginWork();
});

describe('usePostLoginWorkHeld', () => {
  it('holds only during the moment after a sign-in, until the profile has answered', () => {
    const { result, rerender } = renderHook(() => usePostLoginWorkHeld());
    expect(result.current).toBe(false);

    session.isPostLoginHold = true;
    rerender();
    expect(result.current).toBe(true);

    act(() => releasePostLoginWork());
    expect(result.current).toBe(false);
  });

  it('ends with the hold itself when the profile never answers', () => {
    session.isPostLoginHold = true;
    const { result, rerender } = renderHook(() => usePostLoginWorkHeld());
    expect(result.current).toBe(true);
    session.isPostLoginHold = false;
    rerender();
    expect(result.current).toBe(false);
  });

  it('holds again for the next sign-in', () => {
    session.isPostLoginHold = true;
    const { result } = renderHook(() => usePostLoginWorkHeld());
    act(() => releasePostLoginWork());
    expect(result.current).toBe(false);
    act(() => resetPostLoginWork());
    expect(result.current).toBe(true);
  });
});

describe('useMemberIntelligence after a sign-in', () => {
  it('waits for the profile, reading as loading, then asks once', async () => {
    session.isPostLoginHold = true;
    const { result } = renderHook(() => useMemberIntelligence(), { wrapper });
    await tick();
    expect(asked(MEMBER_INTELLIGENCE_PATH)).toBe(0);
    expect(result.current.data).toBeUndefined();
    expect(result.current.isLoading).toBe(true);

    act(() => releasePostLoginWork());
    await waitFor(() => expect(result.current.data).toEqual(MEMBERSHIPS));
    expect(asked(MEMBER_INTELLIGENCE_PATH)).toBe(1);
    expect(result.current.isLoading).toBe(false);
  });

  it('asks at once for a caller that is waiting for the answer', async () => {
    session.isPostLoginHold = true;
    const { result } = renderHook(
      () => useMemberIntelligence(undefined, { urgent: true }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.data).toEqual(MEMBERSHIPS));
    expect(asked(MEMBER_INTELLIGENCE_PATH)).toBe(1);
  });

  it('asks at once for a restored session', async () => {
    const { result } = renderHook(() => useMemberIntelligence(), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual(MEMBERSHIPS));
    expect(asked(MEMBER_INTELLIGENCE_PATH)).toBe(1);
  });

  it('does not read as loading when it is simply off or signed out', async () => {
    session.isPostLoginHold = true;
    const off = renderHook(
      () => useMemberIntelligence(undefined, { enabled: false }),
      { wrapper },
    );
    expect(off.result.current.isLoading).toBe(false);

    session.jwt = undefined;
    const signedOut = renderHook(() => useMemberIntelligence(), { wrapper });
    expect(signedOut.result.current.isLoading).toBe(false);
    await tick();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('useConnectAgentAvailability after a sign-in', () => {
  it('waits for the profile, answering "no" meanwhile, then asks once', async () => {
    session.isPostLoginHold = true;
    const { result } = renderHook(() => useConnectAgentAvailability(), {
      wrapper,
    });
    await tick();
    expect(asked(CONNECT_AGENT)).toBe(0);
    expect(result.current).toEqual({ available: false });

    act(() => releasePostLoginWork());
    await waitFor(() => expect(result.current).toEqual(AGENT));
    expect(asked(CONNECT_AGENT)).toBe(1);
  });

  it('asks at once for a restored session', async () => {
    const { result } = renderHook(() => useConnectAgentAvailability(), {
      wrapper,
    });
    await waitFor(() => expect(result.current).toEqual(AGENT));
    expect(asked(CONNECT_AGENT)).toBe(1);
  });
});
