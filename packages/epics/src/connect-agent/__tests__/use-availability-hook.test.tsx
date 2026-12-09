// @vitest-environment jsdom
import React from 'react';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  value: { isAuthenticated: true, user: { id: 'person-a' } } as {
    isAuthenticated: boolean;
    user?: { id: string };
  },
  jwt: 'token-a' as string | undefined,
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => auth.value,
}));
vi.mock('@hypha-platform/core/use-jwt', () => ({
  useJwt: () => ({ jwt: auth.jwt }),
}));

import { useConnectAgentAvailability } from '../use-connect-agent-availability';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    {children}
  </SWRConfig>
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { isAuthenticated: true, user: { id: 'person-a' } };
  auth.jwt = 'token-a';
});

describe('useConnectAgentAvailability', () => {
  it('goes back to unavailable when the person signs out, even if the token lingers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          available: true,
          mcpUrl: 'https://mcp.example.test/mcp',
          authUrl: 'https://auth.example.test',
        }),
      })),
    );
    const { result, rerender } = renderHook(
      () => useConnectAgentAvailability(),
      { wrapper },
    );
    await waitFor(() => expect(result.current.available).toBe(true));

    // Signed out: useJwt still hands back the last token.
    auth.value = { isAuthenticated: false, user: undefined };
    rerender();
    expect(result.current.available).toBe(false);
  });

  it("does not show one person the previous person's answer while theirs loads", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          available: true,
          mcpUrl: 'https://mcp.example.test/mcp',
          authUrl: 'https://auth.example.test',
        }),
      })),
    );
    const { result, rerender } = renderHook(
      () => useConnectAgentAvailability(),
      { wrapper },
    );
    await waitFor(() => expect(result.current.available).toBe(true));

    // Person B signs in on the same tab; their request has not finished.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined)),
    );
    auth.value = { isAuthenticated: true, user: { id: 'person-b' } };
    auth.jwt = 'token-b';
    rerender();
    expect(result.current.available).toBe(false);
  });
});
