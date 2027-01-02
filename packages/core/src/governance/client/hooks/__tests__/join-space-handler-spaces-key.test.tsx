// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import useSWR, { SWRConfig, unstable_serialize, type Cache } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The join-space handler reads the public list of all spaces. It used to keep
 * its own copy under `[endpoint, token]`; it now reads the entry every other
 * reader shares, still only once the session has a token.
 */

const session = vi.hoisted(() => ({ jwt: undefined as string | undefined }));

vi.mock('@hypha-platform/core/client', () => ({
  useJwt: () => ({ jwt: session.jwt, isLoadingJwt: false }),
  useSpaceBySlug: () => ({ space: undefined, isLoading: false }),
  publicClient: {},
  getProposalDetails: () => ({}),
  getSpaceDetails: () => ({}),
}));
vi.mock('@hypha-platform/core/generated', () => ({
  daoSpaceFactoryImplementationAbi: [],
  daoProposalsImplementationConfig: { abi: [] },
}));
vi.mock('../../../server/actions', () => ({
  createAgreementAction: async () => undefined,
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'garden' }),
}));

import { allSpacesKey } from '../../../../common/swr-keys';
import { useJoinSpaceProposalHandler } from '../useJoinSpaceProposalHandler';

const LIST = '/api/v1/spaces?parentOnly=false';
const SPACES = [{ id: 1, slug: 'garden', web3SpaceId: 11 }];

const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>();
let cache: Cache;

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig
    value={{ provider: () => cache as never, dedupingInterval: 5_000 }}
  >
    {children}
  </SWRConfig>
);

/** Another reader of the list, e.g. `useDbSpaces({ parentOnly: false })`. */
const useOtherReader = () =>
  useSWR(allSpacesKey(), ([url]) => fetch(url).then((res) => res.json()));

const settle = () =>
  act(async () => {
    await Promise.resolve();
  });

beforeEach(() => {
  session.jwt = undefined;
  cache = new Map() as unknown as Cache;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json(SPACES));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useJoinSpaceProposalHandler: the list of all spaces', () => {
  it('shares one request with the other readers of the list', async () => {
    session.jwt = 'token-sentinel';
    const { result } = renderHook(
      () => ({
        handler: useJoinSpaceProposalHandler({ authToken: 'token-sentinel' }),
        other: useOtherReader(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.other.data).toEqual(SPACES));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cache.get(unstable_serialize([LIST]))?.data).toEqual(SPACES);
    expect(
      cache.get(unstable_serialize([LIST, 'token-sentinel'])),
    ).toBeUndefined();
  });

  it('asks for the public list with no token, and not again when the token is renewed', async () => {
    session.jwt = 'token-sentinel';
    const { rerender } = renderHook(
      () => useJoinSpaceProposalHandler({ authToken: 'token-sentinel' }),
      { wrapper },
    );
    await waitFor(() =>
      expect(cache.get(unstable_serialize([LIST]))?.data).toEqual(SPACES),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit?];
    expect(url).toBe(LIST);
    expect(init?.headers ?? {}).not.toHaveProperty('Authorization');
    expect(JSON.stringify(init ?? {})).not.toContain('token-sentinel');

    session.jwt = 'renewed-token-sentinel';
    rerender();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('still reads nothing before the session has a token', async () => {
    renderHook(() => useJoinSpaceProposalHandler({ authToken: null }), {
      wrapper,
    });
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
