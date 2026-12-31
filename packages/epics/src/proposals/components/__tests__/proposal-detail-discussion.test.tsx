// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ActionCapabilitiesProvider,
  type ActionCapabilitiesValue,
} from '../../../common/action-capabilities';

/**
 * Where the proposal's discussion shows: the main app always; a white-label
 * page (`readOnly`) only where the delivery's chat engine runs. Everything
 * around it is stubbed: only the gate is under test.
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
    useSpaceDetailsWeb3Rpc: () => ({ spaceDetails: undefined }),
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
vi.mock('../proposal-head', () => ({ ProposalHead: () => null }));
vi.mock('../form-voting', () => ({ FormVoting: () => null }));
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

const HOST: ActionCapabilitiesValue = {
  unsupportedActions: 'hide',
  fullAppOrigin: 'https://app.example',
  pipelineData: true,
  voteLive: true,
};

function detail(readOnly: boolean) {
  return (
    <ProposalDetail
      readOnly={readOnly}
      documentSlug="proposal-1"
      title="A proposal"
      spaceSlug="sandbox"
      closeUrl="/en/agreements"
      creator={{ avatar: '', name: 'Ada', surname: 'Lovelace' }}
      isLoading={false}
      onAccept={async () => undefined}
      onReject={async () => undefined}
      onCheckProposalExpiration={async () => undefined}
      dbTokens={[]}
    />
  );
}

afterEach(cleanup);

describe('ProposalDetail discussion', () => {
  it('the main app shows it (no provider, no readOnly)', () => {
    render(detail(false));
    expect(screen.getByTestId('proposal-discussion')).toBeTruthy();
  });

  it('a readOnly page leaves it out without a capability', () => {
    render(detail(true));
    expect(screen.queryByTestId('proposal-discussion')).toBeNull();
    cleanup();
    render(
      <ActionCapabilitiesProvider value={HOST}>
        {detail(true)}
      </ActionCapabilitiesProvider>,
    );
    expect(screen.queryByTestId('proposal-discussion')).toBeNull();
  });

  it('a Core Contributor proposal still shows the discussion', () => {
    render(
      <ProposalDetail
        readOnly={false}
        documentSlug="proposal-1"
        documentId={10}
        title="A proposal"
        spaceSlug="sandbox"
        closeUrl="/en/agreements"
        creator={{ avatar: '', name: 'Ada', surname: 'Lovelace' }}
        isLoading={false}
        label="Core Contributor"
        onAccept={async () => undefined}
        onReject={async () => undefined}
        onCheckProposalExpiration={async () => undefined}
        dbTokens={[]}
        chatRoomResolved
      />,
    );
    expect(screen.getByTestId('proposal-discussion')).toBeTruthy();
    const more = screen.getByText('sections.moreDetails').closest('details');
    expect(
      more?.querySelector('[data-testid="core-contributor-details"]'),
    ).toBeTruthy();
  });

  it('a readOnly page shows it where the chat engine runs', () => {
    render(
      <ActionCapabilitiesProvider
        value={{ ...HOST, discussion: true, agentReplies: false }}
      >
        {detail(true)}
      </ActionCapabilitiesProvider>,
    );
    expect(screen.getByTestId('proposal-discussion')).toBeTruthy();
  });
});
