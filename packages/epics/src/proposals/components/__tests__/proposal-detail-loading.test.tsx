// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * What each part of the proposal view waits for. The head and the body come
 * from the document; only the voting block also waits for the on-chain
 * details. An uploaded image shows once the space banner is known, which the
 * caller can hand over instead of leaving it to the space request. Everything
 * around these is stubbed.
 */

const UPLOAD = 'https://files.example/upload-sentinel.png';
const BANNER = 'https://files.example/banner-sentinel.png';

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
    // The space request has not answered yet.
    useSpaceBySlug: () => ({ space: undefined, isLoading: true }),
    // The space's own on-chain details are in.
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
  ProposalHead: ({
    isLoading,
    web3SpaceId,
  }: {
    isLoading?: boolean;
    web3SpaceId?: number;
  }) => (
    <div
      data-testid="head"
      data-loading={String(Boolean(isLoading))}
      data-space-id={web3SpaceId === undefined ? 'none' : String(web3SpaceId)}
    />
  ),
}));
vi.mock('../form-voting', () => ({
  FormVoting: ({ isLoading }: { isLoading?: boolean }) => (
    <div data-testid="voting" data-loading={String(Boolean(isLoading))} />
  ),
}));
vi.mock('../proposal-discussion-chat', () => ({
  ProposalDiscussionChat: () => null,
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
  () => ({ ProposalCoreContributorData: () => null }),
);

import { ProposalDetail } from '../proposal-detail';

type DetailProps = React.ComponentProps<typeof ProposalDetail>;

function detail(props: Partial<DetailProps>) {
  return (
    <ProposalDetail
      documentSlug="proposal-1"
      title="A proposal"
      spaceSlug="sandbox"
      closeUrl="/en/agreements"
      creator={{ avatar: '', name: 'Ada', surname: 'Lovelace' }}
      isLoading={false}
      dbTokens={[]}
      {...props}
    />
  );
}

const loading = (testId: string) =>
  screen.getByTestId(testId).getAttribute('data-loading');

const shownImages = () =>
  Array.from(document.querySelectorAll('img')).map((img) =>
    img.getAttribute('src'),
  );

afterEach(cleanup);

describe('ProposalDetail loading', () => {
  it('shows the head while the on-chain details are still on their way', () => {
    render(detail({ isLoading: false, isProposalDataPending: true }));
    expect(loading('head')).toBe('false');
    expect(loading('voting')).toBe('true');
  });

  it('keeps everything loading until the document has loaded', () => {
    render(detail({ isLoading: true, isProposalDataPending: false }));
    expect(loading('head')).toBe('true');
    expect(loading('voting')).toBe('true');
  });

  it('shows the voting block once the document and the chain have answered', () => {
    render(detail({ isLoading: false, isProposalDataPending: false }));
    expect(loading('head')).toBe('false');
    expect(loading('voting')).toBe('false');
  });

  it("gives the head the space id it was handed, before the space's own request", () => {
    render(detail({ web3SpaceId: 987_654_321 }));
    expect(screen.getByTestId('head').getAttribute('data-space-id')).toBe(
      '987654321',
    );
  });
});

describe('ProposalDetail uploaded image', () => {
  it('waits for the space request when the banner was not handed over', () => {
    render(detail({ leadImage: UPLOAD }));
    expect(shownImages()).not.toContain(UPLOAD);
  });

  it('shows an upload at once when the banner was handed over', () => {
    render(detail({ leadImage: UPLOAD, spaceLeadImage: BANNER }));
    expect(shownImages()).toContain(UPLOAD);
  });

  it('shows an upload at once for a space known to have no banner', () => {
    render(detail({ leadImage: UPLOAD, spaceLeadImage: null }));
    expect(shownImages()).toContain(UPLOAD);
  });

  it('never shows the space banner as if it were an upload', () => {
    render(detail({ leadImage: BANNER, spaceLeadImage: BANNER }));
    expect(shownImages()).not.toContain(BANNER);
  });
});
