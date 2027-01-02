// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { SWRConfig } from 'swr';
import { afterEach, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ isPostLoginHold: false }));

vi.mock('@hypha-platform/core/client', () => ({
  useJwt: () => ({
    jwt: 'jwt',
    isLoadingJwt: false,
    isPostLoginHold: auth.isPostLoginHold,
  }),
}));

import { useMatrixToken } from '../use-matrix-token';
import {
  requestMatrixEngine,
  resetMatrixEngineDemandForTests,
} from '../../providers/matrix-context';

const token = {
  accessToken: 'new',
  userId: '@a:test',
  homeserverUrl: 'http://hs.test',
  elementConfig: { theme: 'light' },
};

afterEach(() => {
  auth.isPostLoginHold = false;
  resetMatrixEngineDemandForTests();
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

const freshCache = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
    {children}
  </SWRConfig>
);

it('asks for no token while a sign-in is settling, and asks when it has settled', async () => {
  const fetchMock = vi.fn(async () => Response.json(token));
  vi.stubGlobal('fetch', fetchMock);
  auth.isPostLoginHold = true;
  const { result, rerender } = renderHook(() => useMatrixToken(), {
    wrapper: freshCache,
  });
  await act(async () => {
    await Promise.resolve();
  });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(result.current.matrixToken).toBeUndefined();
  // Reads as a token on its way, not as "no chat".
  expect(result.current.isLoading).toBe(true);
  expect(result.current.error).toBeNull();

  auth.isPostLoginHold = false;
  rerender();
  await waitFor(() => expect(result.current.matrixToken).toEqual(token));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(result.current.isLoading).toBe(false);
});

it('asks for the token at once when a screen that shows chat asks for it', async () => {
  const fetchMock = vi.fn(async () => Response.json(token));
  vi.stubGlobal('fetch', fetchMock);
  auth.isPostLoginHold = true;
  const { result } = renderHook(() => useMatrixToken(), {
    wrapper: freshCache,
  });
  await act(async () => {
    await Promise.resolve();
  });
  expect(fetchMock).not.toHaveBeenCalled();

  act(() => requestMatrixEngine());
  await waitFor(() => expect(result.current.matrixToken).toEqual(token));
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('asks for the token at once for a restored session', async () => {
  const fetchMock = vi.fn(async () => Response.json(token));
  vi.stubGlobal('fetch', fetchMock);
  const { result } = renderHook(() => useMatrixToken(), {
    wrapper: freshCache,
  });
  await waitFor(() => expect(result.current.matrixToken).toEqual(token));
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('gives an explicit refresh its token while a sign-in is settling', async () => {
  const fetchMock = vi.fn(async () => Response.json(token));
  vi.stubGlobal('fetch', fetchMock);
  auth.isPostLoginHold = true;
  const { result } = renderHook(() => useMatrixToken(), {
    wrapper: freshCache,
  });
  await act(async () => {
    await Promise.resolve();
  });
  expect(fetchMock).not.toHaveBeenCalled();

  // A client that is already running met a rejected token. "Nothing" here
  // would read as "no session" and leave it on the rejected token.
  let refreshed: unknown;
  await act(async () => {
    refreshed = await result.current.refreshMatrixToken();
  });
  expect(refreshed).toEqual(token);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('reports a failed explicit refresh while a sign-in is settling', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('down', { status: 503 })),
  );
  auth.isPostLoginHold = true;
  const { result } = renderHook(() => useMatrixToken(), {
    wrapper: freshCache,
  });
  await act(async () => {
    await expect(result.current.refreshMatrixToken()).rejects.toThrow('503');
  });
});
