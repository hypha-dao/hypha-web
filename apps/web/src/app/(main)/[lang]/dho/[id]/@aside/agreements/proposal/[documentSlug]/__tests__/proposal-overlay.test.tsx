// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What the proposal overlay waits for, and what it asks for. The document is
 * enough for the head and the body; the on-chain details only hold back the
 * voting block. The space-scoped reads use the row the server handed over,
 * and the whole members roster is only asked for where it is read. Once the
 * proposal and its vote are in, the overlay reports it, which is what the nav
 * bars wait for before they prefetch other screens.
 */

type DetailProps = Record<string, unknown>;

const state = vi.hoisted(() => ({
  document: undefined as Record<string, unknown> | undefined,
  documentLoading: false,
  proposalDetails: undefined as Record<string, unknown> | undefined,
  proposalError: undefined as unknown,
  clientSpace: undefined as Record<string, unknown> | undefined,
  detailProps: undefined as DetailProps | undefined,
  membersArgs: [] as Array<Record<string, unknown>>,
  documentsArgs: [] as Array<Record<string, unknown>>,
  settledHolds: 0,
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'demo', lang: 'en', documentSlug: 'a-proposal' }),
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('@hypha-platform/ui', () => ({
  LoadingBackdrop: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  Button: () => null,
}));
vi.mock('@hypha-platform/epics', () => ({
  ProposalOverlayShell: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  ProposalDetail: (props: DetailProps) => {
    state.detailProps = props;
    return null;
  },
  resolveInviteLeadImage: ({ leadImage }: { leadImage?: string }) => leadImage,
  PROPOSAL_DOCUMENTS_DEFAULT_ORDER: [],
  useSpaceDocumentsWithStatuses: (args: Record<string, unknown>) => {
    state.documentsArgs.push(args);
    return { update: async () => undefined };
  },
  useDbTokens: () => ({ tokens: [] }),
  holdDetailScreenSettled: () => {
    state.settledHolds += 1;
    return () => {
      state.settledHolds -= 1;
    };
  },
}));
vi.mock('@hypha-platform/core/client', () => ({
  useJwt: () => ({ jwt: null }),
  useProposalDetailsWeb3Rpc: () => ({
    proposalDetails: state.proposalDetails,
    isLoading: false,
    error: state.proposalError,
    refreshUntilVoteApplied: async () => undefined,
  }),
  useMyVote: () => ({ mutate: async () => undefined, myVote: null }),
  useVote: () => ({
    handleAccept: async () => undefined,
    handleReject: async () => undefined,
    handleCheckProposalExpiration: async () => undefined,
    isCheckingExpiration: false,
  }),
  useSpaceBySlug: () => ({ space: state.clientSpace }),
  extractRevertReason: () => '',
  isUserRejectedRequest: () => false,
}));
vi.mock('@web/hooks/use-members', () => ({
  useMembers: (args: Record<string, unknown>) => {
    state.membersArgs.push(args);
    return { persons: { data: undefined }, spaces: { data: undefined } };
  },
}));
vi.mock('@web/hooks/use-document-slug', () => ({
  useDocumentSlug: () => 'a-proposal',
}));
vi.mock('@web/hooks/use-document-by-slug', () => ({
  useDocumentBySlug: () => ({
    document: state.document,
    isLoading: state.documentLoading,
  }),
}));

import { ProposalOverlay } from '../proposal-overlay';

const SERVER_SPACE = {
  slug: 'demo',
  web3SpaceId: 987_654_321,
  leadImage: 'https://files.example/banner.png',
};

const proposalDocument = (label: string) => ({
  id: 11,
  title: 'A proposal',
  description: 'Body',
  state: 'proposal',
  label,
  web3ProposalId: 42,
  creatorId: 3,
});

const lastMembersArgs = () => state.membersArgs[state.membersArgs.length - 1];
const lastDocumentsArgs = () =>
  state.documentsArgs[state.documentsArgs.length - 1];

beforeEach(() => {
  state.document = undefined;
  state.documentLoading = false;
  state.proposalDetails = undefined;
  state.proposalError = undefined;
  state.clientSpace = undefined;
  state.detailProps = undefined;
  state.membersArgs = [];
  state.documentsArgs = [];
  state.settledHolds = 0;
});

afterEach(cleanup);

describe('proposal overlay loading', () => {
  it('shows the document while the on-chain details are still on their way', () => {
    state.document = proposalDocument('Space Context');

    render(<ProposalOverlay space={SERVER_SPACE} />);

    expect(state.detailProps?.isLoading).toBe(false);
    expect(state.detailProps?.isProposalDataPending).toBe(true);
    expect(state.detailProps?.title).toBe('A proposal');
  });

  it('stops holding the voting block once the chain has answered', () => {
    state.document = proposalDocument('Space Context');
    state.proposalDetails = { tokens: [] };

    render(<ProposalOverlay space={SERVER_SPACE} />);

    expect(state.detailProps?.isLoading).toBe(false);
    expect(state.detailProps?.isProposalDataPending).toBe(false);
  });

  it('stops holding the voting block when the chain read fails', () => {
    state.document = proposalDocument('Space Context');
    state.proposalError = new Error('rpc down');

    render(<ProposalOverlay space={SERVER_SPACE} />);

    expect(state.detailProps?.isProposalDataPending).toBe(false);
  });

  it('is loading while the document itself is', () => {
    state.documentLoading = true;

    render(<ProposalOverlay space={SERVER_SPACE} />);

    expect(state.detailProps?.isLoading).toBe(true);
  });
});

describe('proposal overlay settled report', () => {
  it('does not report while the document is loading', () => {
    state.documentLoading = true;

    render(<ProposalOverlay space={SERVER_SPACE} />);

    expect(state.settledHolds).toBe(0);
  });

  it('does not report while the vote is still on its way from the chain', () => {
    state.document = proposalDocument('Space Context');

    render(<ProposalOverlay space={SERVER_SPACE} />);

    expect(state.settledHolds).toBe(0);
  });

  it('reports once the document and the vote are in, and withdraws on close', () => {
    state.document = proposalDocument('Space Context');
    const view = render(<ProposalOverlay space={SERVER_SPACE} />);
    expect(state.settledHolds).toBe(0);

    state.proposalDetails = { tokens: [] };
    view.rerender(<ProposalOverlay space={SERVER_SPACE} />);
    expect(state.settledHolds).toBe(1);

    view.unmount();
    expect(state.settledHolds).toBe(0);
  });

  it('reports when the chain read fails, so nothing waits on it for good', () => {
    state.document = proposalDocument('Space Context');
    state.proposalError = new Error('rpc down');

    render(<ProposalOverlay space={SERVER_SPACE} />);

    expect(state.settledHolds).toBe(1);
  });

  it('reports for a document that has no vote on the chain', () => {
    state.document = {
      ...proposalDocument('Space Context'),
      web3ProposalId: null,
    };

    render(<ProposalOverlay space={SERVER_SPACE} />);

    expect(state.settledHolds).toBe(1);
  });
});

describe('proposal overlay space', () => {
  it("uses the server's row before the client's space request answers", () => {
    state.document = proposalDocument('Space Context');

    render(<ProposalOverlay space={SERVER_SPACE} />);

    expect(state.detailProps?.web3SpaceId).toBe(987_654_321);
    expect(state.detailProps?.spaceSlug).toBe('demo');
    expect(state.detailProps?.spaceLeadImage).toBe(
      'https://files.example/banner.png',
    );
    expect(lastDocumentsArgs()).toMatchObject({
      spaceSlug: 'demo',
      spaceId: 987_654_321,
    });
  });

  it("falls back to the client's space request without a server row", () => {
    state.document = proposalDocument('Space Context');

    const { rerender } = render(<ProposalOverlay space={null} />);
    expect(state.detailProps?.web3SpaceId).toBeUndefined();
    expect(state.detailProps?.spaceSlug).toBe('');
    // Not known yet: the detail view waits for the space request itself.
    expect(state.detailProps?.spaceLeadImage).toBeUndefined();

    state.clientSpace = { slug: 'demo', web3SpaceId: 123_456_789 };
    rerender(<ProposalOverlay space={null} />);
    expect(state.detailProps?.web3SpaceId).toBe(123_456_789);
    expect(state.detailProps?.spaceSlug).toBe('demo');
  });
});

describe('proposal overlay members roster', () => {
  it('is not asked for on a proposal that never reads it', () => {
    state.document = proposalDocument('Space Context');

    render(<ProposalOverlay space={SERVER_SPACE} />);

    expect(lastMembersArgs()?.spaceSlug).toBeUndefined();
  });

  it('is not asked for before the document says what the proposal is', () => {
    state.documentLoading = true;

    render(<ProposalOverlay space={SERVER_SPACE} />);

    expect(lastMembersArgs()?.spaceSlug).toBeUndefined();
  });

  it('is asked for on an Update Token proposal, whose resubmit reads it', () => {
    state.document = proposalDocument('Update Token');

    render(<ProposalOverlay space={SERVER_SPACE} />);

    expect(lastMembersArgs()).toMatchObject({
      spaceSlug: 'demo',
      paginationDisabled: true,
    });
  });
});
