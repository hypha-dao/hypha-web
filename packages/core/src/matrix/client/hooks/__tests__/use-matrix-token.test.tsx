// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { SWRConfig } from 'swr';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@hypha-platform/core/client', () => ({
  useJwt: () => ({ jwt: 'jwt', isLoadingJwt: false }),
}));

import { useMatrixToken } from '../use-matrix-token';

const token = {
  accessToken: 'new',
  userId: '@a:test',
  homeserverUrl: 'http://hs.test',
  elementConfig: { theme: 'light' },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('clears the error of a failed load once an explicit refresh succeeds', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const fetchMock = vi.fn(async () => new Response('down', { status: 503 }));
  vi.stubGlobal('fetch', fetchMock);
  const { result } = renderHook(() => useMatrixToken(), {
    wrapper: ({ children }) => (
      <SWRConfig
        value={{ provider: () => new Map(), shouldRetryOnError: false }}
      >
        {children}
      </SWRConfig>
    ),
  });
  await waitFor(() => expect(result.current.error).toContain('503'));

  await act(async () => {
    await expect(result.current.refreshMatrixToken()).rejects.toThrow('503');
  });
  expect(result.current.error).toContain('503');

  fetchMock.mockImplementation(async () => Response.json(token));
  await act(async () => {
    await result.current.refreshMatrixToken();
  });
  expect(result.current.error).toBeNull();
  expect(result.current.matrixToken).toEqual(token);
});
