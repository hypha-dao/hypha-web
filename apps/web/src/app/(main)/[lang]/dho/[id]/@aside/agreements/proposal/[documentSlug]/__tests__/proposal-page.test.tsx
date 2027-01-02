// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What the proposal page asks for when it is only read, and that voting,
 * the expiry check and a withdrawal still refresh what they refreshed.
 * `ProposalDetail` is a stub that shows the props it was given.
 */

type DetailProps = {
  title?: string;
  content?: string;
  isLoading?: boolean;
  isVotingDataLoading?: boolean;
  dbTokens?: unknown[];
  membersForWhitelist?: unknown[];
  spacesForWhitelist?: unknown[];
  onAccept?: () => Promise<void>;
  onCheckProposalExpiration?: () => Promise<void>;
  onWithdrawSuccess?: () => Promise<void>;
};

const state = vi.hoisted(() => ({
  document: undefined as Record<string, unknown> | undefined,
  documentLoading: false,
  proposalDetails: undefined as Record<string, unknown> | undefined,
  proposalError: undefined as Error | undefined,
  detail: undefined as unknown,
  membersArgs: [] as { spaceSlug?: string; paginationDisabled?: boolean }[],
  tokensArgs: [] as { enabled?: boolean }[],
  refreshArgs: [] as { spaceSlug?: string }[],
  order: [] as string[],
}));

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  votersMutate: vi.fn(),
  refreshUntilVoteApplied: vi.fn(),
  handleAccept: vi.fn(),
  handleCheckProposalExpiration: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'garden', lang: 'en' }),
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('@web/hooks/use-document-slug', () => ({
  useDocumentSlug: () => 'ratify-compass',
}));
vi.mock('@web/hooks/use-document-by-slug', () => ({
  useDocumentBySlug: () => ({
    document: state.document,
    isLoading: state.documentLoading,
  }),
}));
vi.mock('@web/hooks/use-members', () => ({
  useMembers: (args: { spaceSlug?: string; paginationDisabled?: boolean }) => {
    state.membersArgs.push(args);
    const loaded = Boolean(args.spaceSlug);
    return {
      persons: { data: loaded ? [{ id: 'person-sentinel' }] : undefined },
      spaces: { data: loaded ? [{ id: 'space-sentinel' }] : undefined },
    };
  },
}));
vi.mock('../../../../../@tab/agreements/constants', () => ({
  getDhoPathAgreements: () => '/en/dho/garden/agreements',
}));
vi.mock('@hypha-platform/ui', () => ({
  LoadingBackdrop: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  Button: () => null,
}));
vi.mock('@hypha-platform/core/client', () => ({
  useJwt: () => ({ jwt: 'token-sentinel' }),
  useProposalDetailsWeb3Rpc: () => ({
    proposalDetails: state.proposalDetails,
    isLoading: !state.proposalDetails && !state.proposalError,
    error: state.proposalError,
    refreshUntilVoteApplied: mocks.refreshUntilVoteApplied,
  }),
  useMyVote: () => ({ mutate: mocks.votersMutate, myVote: null }),
  useVote: () => ({
    handleAccept: mocks.handleAccept,
    handleReject: vi.fn(),
    handleCheckProposalExpiration: mocks.handleCheckProposalExpiration,
    isCheckingExpiration: false,
  }),
  useSpaceBySlug: () => ({ space: { slug: 'garden', web3SpaceId: 42 } }),
  extractRevertReason: (reason: string) => reason,
  isUserRejectedRequest: () => false,
}));
vi.mock('@hypha-platform/epics', () => ({
  PROPOSAL_DOCUMENTS_DEFAULT_ORDER: [],
  ProposalOverlayShell: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  resolveInviteLeadImage: () => undefined,
  useSpaceDocumentsRefresh: (args: { spaceSlug?: string }) => {
    state.refreshArgs.push(args);
    return { update: mocks.update };
  },
  useDbTokens: (args: { enabled?: boolean } = {}) => {
    state.tokensArgs.push(args);
    return { tokens: args.enabled === false ? [] : [{ id: 'token-sentinel' }] };
  },
  // The rule itself has its own test; here only that the page follows it.
  proposalNeedsDbTokens: ({
    proposalDetails,
  }: {
    proposalDetails?: { tokens?: unknown[] };
  }) => Boolean(proposalDetails?.tokens?.length),
  ProposalDetail: (props: DetailProps) => {
    state.detail = props;
    return (
      <div>
        <h1 data-testid="title">{props.isLoading ? '' : props.title}</h1>
        <p data-testid="body">{props.isLoading ? '' : props.content}</p>
      </div>
    );
  },
}));

import { ProposalPage } from '../proposal-page';

const detail = () => state.detail as DetailProps;

const COMPASS = {
  id: 7,
  title: 'Ratify the compass',
  description: 'The mission, in full.',
  label: 'Compass',
  web3ProposalId: 88057,
  creator: { id: 1, name: 'Ada', surname: 'Lovelace' },
};

beforeEach(() => {
  vi.resetAllMocks();
  state.document = COMPASS;
  state.documentLoading = false;
  state.proposalDetails = undefined;
  state.proposalError = undefined;
  state.detail = undefined;
  state.membersArgs = [];
  state.tokensArgs = [];
  state.refreshArgs = [];
  state.order = [];
  mocks.handleAccept.mockImplementation(async () => {
    state.order.push('vote');
  });
  mocks.update.mockImplementation(async () => {
    state.order.push('documents');
  });
  mocks.votersMutate.mockImplementation(async () => {
    state.order.push('voters');
  });
  mocks.refreshUntilVoteApplied.mockImplementation(async () => {
    state.order.push('tally');
  });
  mocks.handleCheckProposalExpiration.mockImplementation(async () => {
    state.order.push('expiry');
  });
});

afterEach(cleanup);

describe('ProposalPage: what shows before the chain answers', () => {
  it('shows the title and text from the document while the on-chain details are still read', () => {
    render(<ProposalPage />);

    expect(screen.getByTestId('title').textContent).toBe('Ratify the compass');
    expect(screen.getByTestId('body').textContent).toBe(
      'The mission, in full.',
    );
    expect(detail().isLoading).toBe(false);
    // Only the voting section waits for the chain.
    expect(detail().isVotingDataLoading).toBe(true);
  });

  it('stops the voting section waiting when the details arrive, or fail', () => {
    state.proposalDetails = { tokens: [] };
    const view = render(<ProposalPage />);
    expect(detail().isVotingDataLoading).toBe(false);

    state.proposalDetails = undefined;
    state.proposalError = new Error('rpc down');
    view.rerender(<ProposalPage />);
    expect(detail().isVotingDataLoading).toBe(false);
    expect(detail().isLoading).toBe(false);
  });

  it('keeps everything loading while the document itself is loading', () => {
    state.document = undefined;
    state.documentLoading = true;
    render(<ProposalPage />);
    expect(detail().isLoading).toBe(true);
    // No document yet, so no proposal to wait for.
    expect(detail().isVotingDataLoading).toBe(false);
  });

  it('has no voting data to wait for on a document that is not on chain', () => {
    state.document = { ...COMPASS, web3ProposalId: null };
    render(<ProposalPage />);
    expect(detail().isVotingDataLoading).toBe(false);
  });
});

describe('ProposalPage: what a read-only view asks for', () => {
  it('asks for no roster and no token list on a proposal that needs neither', () => {
    state.proposalDetails = { tokens: [] };
    render(<ProposalPage />);

    expect(state.membersArgs.length).toBeGreaterThan(0);
    for (const args of state.membersArgs) {
      expect(args.spaceSlug).toBeUndefined();
    }
    expect(state.tokensArgs.length).toBeGreaterThan(0);
    for (const args of state.tokensArgs) expect(args.enabled).toBe(false);
    expect(detail().membersForWhitelist).toBeUndefined();
    expect(detail().spacesForWhitelist).toBeUndefined();
    expect(detail().dbTokens).toEqual([]);
  });

  it('reads the whole roster for an Update Token proposal, which resubmit needs', () => {
    state.document = { ...COMPASS, label: 'Update Token' };
    render(<ProposalPage />);

    expect(state.membersArgs.at(-1)).toEqual({
      spaceSlug: 'garden',
      paginationDisabled: true,
    });
    expect(detail().membersForWhitelist).toEqual([{ id: 'person-sentinel' }]);
    expect(detail().spacesForWhitelist).toEqual([{ id: 'space-sentinel' }]);
  });

  it('reads the token list once the proposal turns out to show a token', () => {
    const view = render(<ProposalPage />);
    expect(state.tokensArgs.at(-1)?.enabled).toBe(false);

    state.proposalDetails = { tokens: [{ symbol: 'ABC' }] };
    view.rerender(<ProposalPage />);
    expect(state.tokensArgs.at(-1)?.enabled).toBe(true);
    expect(detail().dbTokens).toEqual([{ id: 'token-sentinel' }]);
  });

  it('names the space whose documents list it refreshes', () => {
    render(<ProposalPage />);
    expect(state.refreshArgs.at(-1)?.spaceSlug).toBe('garden');
  });
});

describe('ProposalPage: actions refresh what they refreshed before', () => {
  it('after a vote: the documents list, then the voters and the tally', async () => {
    render(<ProposalPage />);
    await act(async () => {
      await detail().onAccept?.();
    });

    expect(state.order.slice(0, 2)).toEqual(['vote', 'documents']);
    expect(new Set(state.order.slice(2))).toEqual(new Set(['voters', 'tally']));
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it('after an expiry check: the documents list', async () => {
    render(<ProposalPage />);
    await act(async () => {
      await detail().onCheckProposalExpiration?.();
    });
    expect(state.order).toEqual(['expiry', 'documents']);
  });

  it('after a withdrawal: the documents list', async () => {
    render(<ProposalPage />);
    await act(async () => {
      await detail().onWithdrawSuccess?.();
    });
    expect(state.order).toEqual(['documents']);
  });
});
