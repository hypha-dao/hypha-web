// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { SWRConfig } from 'swr';
import { afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  lookUp: vi.fn(),
  handleError: vi.fn(),
  jwt: 'jwt' as string | undefined,
}));

vi.mock('@hypha-platform/core/client', () => ({
  browserEnvironment: () => 'production',
  staleDeployment: { handleError: mocks.handleError },
  useJwt: () => ({ jwt: mocks.jwt, isLoadingJwt: false }),
}));
vi.mock('../../../server/actions', () => ({
  getLinkByMatrixUserIdAction: mocks.lookUp,
}));

import { useUserPrivyIdByMatrixId } from '../use-user-privy-id-by-matrix-id';

const render = (matrixUserId: string) =>
  renderHook(() => useUserPrivyIdByMatrixId({ matrixUserId }), {
    wrapper: ({ children }) => (
      <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
    ),
  });

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  mocks.jwt = 'jwt';
});

it('resolves the account id with the session token', async () => {
  mocks.lookUp.mockResolvedValue({ privyUserId: 'did:privy:bob' });
  const { result } = render('@bob:test');
  await waitFor(() => expect(result.current.privyUserId).toBe('did:privy:bob'));
  expect(result.current.error).toBeNull();
  expect(mocks.lookUp).toHaveBeenCalledWith(
    { matrixUserId: '@bob:test', environment: 'production' },
    { authToken: 'jwt' },
  );
});

it('leaves the account id empty when the lookup is refused', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  mocks.lookUp.mockRejectedValue(new Error('refused'));
  const { result } = render('@refused:test');
  await waitFor(() => expect(result.current.error).toBe('refused'));
  expect(result.current.privyUserId).toBeUndefined();
});

it('asks nothing without a session', async () => {
  mocks.jwt = undefined;
  const { result } = render('@signed-out:test');
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.privyUserId).toBeUndefined();
  expect(mocks.lookUp).not.toHaveBeenCalled();
});
