// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type AuthState = {
  getAccessToken: () => Promise<string | null>;
  user: { id: string } | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isLoginSettling?: boolean;
};

const auth = vi.hoisted(() => ({ state: null as unknown as AuthState }));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => auth.state,
}));

import { useJwt } from '../useJwt';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
);

const getAccessToken = vi.fn<[], Promise<string | null>>();

beforeEach(() => {
  getAccessToken.mockReset();
  getAccessToken.mockResolvedValue('token-sentinel');
  auth.state = {
    getAccessToken,
    user: { id: 'did:privy:jwt-test' },
    isAuthenticated: true,
    isLoading: false,
  };
});

afterEach(() => {
  cleanup();
});

it('waits for the sign-in modal to close before it asks for the token', async () => {
  auth.state = { ...auth.state, isLoginSettling: true };
  const { result, rerender } = renderHook(() => useJwt(), { wrapper });

  // Still loading for callers, and nothing was requested.
  expect(result.current.jwt).toBeUndefined();
  expect(result.current.isLoadingJwt).toBe(true);
  expect(getAccessToken).not.toHaveBeenCalled();

  auth.state = { ...auth.state, isLoginSettling: false };
  rerender();

  await waitFor(() => expect(result.current.jwt).toBe('token-sentinel'));
  expect(result.current.isLoadingJwt).toBe(false);
  expect(getAccessToken).toHaveBeenCalledTimes(1);
});

it('asks for the token at once when no sign-in is settling', async () => {
  // `isLoginSettling` absent: a session restored on page load.
  const { result } = renderHook(() => useJwt(), { wrapper });

  await waitFor(() => expect(result.current.jwt).toBe('token-sentinel'));
  expect(getAccessToken).toHaveBeenCalledTimes(1);
});
