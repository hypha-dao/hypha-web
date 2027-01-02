// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * What waits for the chain on a proposal: the voting section only. The head
 * (title, creator, label) and the media come from the document and must not
 * be held behind a skeleton while the on-chain details are read. Everything
 * around is stubbed: only what each part is told about loading is under test.
 */

vi.mock('next/image', () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    <img alt={props.alt ?? ''} src={props.src as string} />
  ),
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/en/proposal' }));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ isAuthenticated: true }),
  useAccessTokenReady: () => ({
    getAccessToken: async () => null,
    isAuthenticated: true,
    isAuthLoading: false,
    accessTokenReady: true,
  }),
}));
vi.mock('@hypha-platform/core/client', async () => {
  const actual = await vi.importActual<
    typeof import('@hypha-platform/core/client')
  >('@hypha-platform/core/client');
  return {
    ...actual,
    useProposalDetailsWeb3Rpc: () => ({ proposalDetails: undefined }),
    useSpaceDetailsWeb3Rpc: () => ({ spaceDetails: { quorum: 50, unity: 80 } }),
    useSpaceMinProposalDuration: () => ({ duration: undefined }),
  };
});
vi.mock('@hypha-platform/ui/server', () => ({ MarkdownSuspense: () => null }));
vi.mock('@hypha-platform/epics', () => ({
  ButtonClose: () => null,
  ExpireProposalBanner: () => null,
}));
vi.mock('../../../governance', async () => {
  const stub = () => null;
  return new Proxy(
    {
      useSpaceDocumentsWithStatuses: () => ({ documents: undefined }),
      PROPOSAL_DOCUMENTS_DEFAULT_ORDER: [],
    } as Record<string | symbol, unknown>,
    {
      // Every other export is an empty component. `then` stays undefined so
      // the module is not taken for a promise.
      get: (target, key) =>
        key in target
          ? target[key]
          : typeof key === 'string' && key !== 'then'
          ? stub
          : undefined,
    },
  );
});
vi.mock('../../../governance/components/proposal-activate-spaces-data', () => ({
  ProposalActivateSpacesData: () => null,
}));
vi.mock('../../../spaces/components/transparency-level', () => ({
  TransparencyLevel: () => null,
}));
vi.mock('../../../hooks', () => ({ useDbSpaces: () => ({ spaces: [] }) }));
vi.mock('../proposal-head', () => ({
  ProposalHead: (props: { isLoading?: boolean; title?: string }) => (
    <div data-testid="head" data-loading={String(Boolean(props.isLoading))}>
      {props.title}
    </div>
  ),
}));
vi.mock('../form-voting', () => ({
  FormVoting: (props: { isLoading?: boolean }) => (
    <div data-testid="voting" data-loading={String(Boolean(props.isLoading))} />
  ),
}));
vi.mock('../proposal-discussion-chat', () => ({
  ProposalDiscussionChat: () => <div data-testid="proposal-discussion" />,
}));
vi.mock(
  '../../../space-core-contributors/hooks/use-space-core-contributors',
  () => ({
    useSpaceCoreContributorByDocumentId: () => ({
      role: null,
      isLoading: false,
      error: null,
    }),
  }),
);
vi.mock(
  '../../../space-core-contributors/components/proposal-core-contributor-data',
  () => ({
    ProposalCoreContributorData: () => (
      <div data-testid="core-contributor-details" />
    ),
  }),
);

import { ProposalDetail } from '../proposal-detail';

function detail(props: { isLoading: boolean; isVotingDataLoading?: boolean }) {
  return (
    <ProposalDetail
      documentSlug="proposal-1"
      title="Ratify the compass"
      spaceSlug="sandbox"
      closeUrl="/en/agreements"
      creator={{ avatar: '', name: 'Ada', surname: 'Lovelace' }}
      onAccept={async () => undefined}
      onReject={async () => undefined}
      onCheckProposalExpiration={async () => undefined}
      dbTokens={[]}
      {...props}
    />
  );
}

const loading = (testId: string) =>
  screen.getByTestId(testId).getAttribute('data-loading');

afterEach(cleanup);

describe('ProposalDetail loading', () => {
  it('shows the head at once and keeps only the voting section loading while the chain is read', () => {
    render(detail({ isLoading: false, isVotingDataLoading: true }));
    expect(loading('head')).toBe('false');
    expect(screen.getByTestId('head').textContent).toBe('Ratify the compass');
    expect(loading('voting')).toBe('true');
  });

  it('shows the voting section once the chain has answered', () => {
    render(detail({ isLoading: false, isVotingDataLoading: false }));
    expect(loading('head')).toBe('false');
    expect(loading('voting')).toBe('false');
  });

  it('keeps everything loading while the document itself is loading', () => {
    render(detail({ isLoading: true, isVotingDataLoading: true }));
    expect(loading('head')).toBe('true');
    expect(loading('voting')).toBe('true');
  });

  it('is unchanged for a caller that does not pass the new flag', () => {
    render(detail({ isLoading: false }));
    expect(loading('head')).toBe('false');
    expect(loading('voting')).toBe('false');
  });
});
