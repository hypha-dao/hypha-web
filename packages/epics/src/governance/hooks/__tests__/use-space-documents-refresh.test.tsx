// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  isAuthenticated: true,
  isAuthLoading: false,
  accessTokenReady: true,
}));
const chainReads = vi.hoisted(() => ({ proposals: 0, withdrawn: 0 }));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAccessTokenReady: () => ({
    getAccessToken: async () => 'token-sentinel',
    ...auth,
  }),
}));
vi.mock('@hypha-platform/core/client', () => ({
  DirectionType: { ASC: 'asc', DESC: 'desc' },
  POLL: { BACKGROUND: 0 },
  DOCUMENT_LABEL_BADGE_KEYS: {},
  normalizeProposalDocumentLabel: () => '',
  useSpaceProposalsWeb3Rpc: ({ spaceId }: { spaceId: unknown }) => {
    if (spaceId != null) chainReads.proposals += 1;
    return {
      spaceProposalsIds: { accepted: [], rejected: [] },
      isLoading: false,
      error: undefined,
    };
  },
  useWithdrawnProposalsWeb3Rpc: ({ spaceId }: { spaceId: unknown }) => {
    if (spaceId != null) chainReads.withdrawn += 1;
    return { withdrawnProposalsIds: [], isLoading: false, error: undefined };
  },
}));

import {
  PROPOSAL_DOCUMENTS_DEFAULT_ORDER,
  useSpaceDocumentsRefresh,
  useSpaceDocumentsWithStatuses,
} from '../use-space-documents-with-statuses';

const LIST = '/api/v1/spaces/garden/documents/all?order=-createdAt';

const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>();
/** Documents the server returns; changed to tell a refetch from a cache hit. */
let served: { id: number; web3ProposalId: number }[];

function Cache({ children }: { children: React.ReactNode }) {
  return (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      {children}
    </SWRConfig>
  );
}

let update: () => Promise<unknown>;
function Voter({ spaceSlug = 'garden' }: { spaceSlug?: string }) {
  update = useSpaceDocumentsRefresh({
    spaceSlug,
    order: PROPOSAL_DOCUMENTS_DEFAULT_ORDER,
  }).update;
  return null;
}

let onVoting: number[] = [];
function Reader() {
  const { documents } = useSpaceDocumentsWithStatuses({
    spaceSlug: 'garden',
    spaceId: 42,
    order: PROPOSAL_DOCUMENTS_DEFAULT_ORDER,
  });
  onVoting = documents.onVoting.map((doc) => doc.id);
  return null;
}

beforeEach(() => {
  auth.isAuthenticated = true;
  auth.isAuthLoading = false;
  auth.accessTokenReady = true;
  chainReads.proposals = 0;
  chainReads.withdrawn = 0;
  onVoting = [];
  served = [{ id: 1, web3ProposalId: 11 }];
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json(served));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useSpaceDocumentsRefresh', () => {
  it('reads nothing by being on the page: no list, no chain', async () => {
    render(
      <Cache>
        <Voter />
      </Cache>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(chainReads).toEqual({ proposals: 0, withdrawn: 0 });
  });

  it('refreshes the list for its readers, and resolves when they have it', async () => {
    render(
      <Cache>
        <Reader />
        <Voter />
      </Cache>,
    );
    await waitFor(() => expect(onVoting).toEqual([1]));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(LIST);

    served = [
      { id: 1, web3ProposalId: 11 },
      { id: 2, web3ProposalId: 12 },
    ];
    await act(async () => {
      await update();
    });
    // One more request for the same list, done by the time `update` resolved.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]![0]).toBe(LIST);
    expect(onVoting).toEqual([1, 2]);
  });

  it('does nothing, and does not fail, when no reader is on screen', async () => {
    render(
      <Cache>
        <Voter />
      </Cache>,
    );
    await act(async () => {
      await update();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does nothing until the space and the session are known', async () => {
    auth.accessTokenReady = false;
    const view = render(
      <Cache>
        <Reader />
        <Voter spaceSlug="" />
      </Cache>,
    );
    await act(async () => {
      await update();
    });
    expect(fetchMock).not.toHaveBeenCalled();

    view.rerender(
      <Cache>
        <Reader />
        <Voter />
      </Cache>,
    );
    await act(async () => {
      await update();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
