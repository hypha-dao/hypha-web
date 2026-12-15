// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FormVoting } from '../form-voting';

const mocks = vi.hoisted(() => ({
  withdrawProposal: vi.fn(),
  deleteAgreementBySlug: vi.fn(),
  routerPush: vi.fn(),
  routerRefresh: vi.fn(),
  onWithdraw: undefined as undefined | (() => Promise<void>),
  onResubmit: undefined as undefined | (() => Promise<void>),
}));

vi.mock('@hypha-platform/core/client', () => ({
  useMyVote: () => ({ myVote: null, mutate: vi.fn() }),
  useIsDelegate: () => ({ isDelegate: false }),
  useMe: () => ({ person: { address: '0xabc' } }),
  useWithdrawProposal: () => ({
    withdrawProposal: mocks.withdrawProposal,
    isWithdrawing: false,
  }),
  useJwt: () => ({ jwt: 'token' }),
  useAgreementMutationsWeb2Rsc: () => ({
    deleteAgreementBySlug: mocks.deleteAgreementBySlug,
  }),
  useSpaceMinProposalDuration: () => ({ duration: 0 }),
  useSpaceBySlug: () => ({ space: undefined }),
  normalizeProposalDocumentLabel: (l: string) => l,
  SPACE_CONTEXT_DOCUMENT_LABEL: 'Space Context',
  sectionKeysFromProposalMarkdown: () => [],
}));
vi.mock('@hypha-platform/core/governance/server/actions', () => ({
  getTokenUpdateByDocumentIdAction: vi.fn(),
}));
vi.mock('../../../spaces', () => ({
  useSpaceMember: () => ({ isMember: true }),
}));
vi.mock('@hypha-platform/ui', () => ({
  Button: ({ children, ...rest }: React.ComponentProps<'button'>) => (
    <button {...(rest as object)}>{children}</button>
  ),
  Skeleton: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Separator: () => null,
  Image: () => null,
}));
vi.mock('@hypha-platform/ui-utils', () => ({
  getDurationParts: () => ({}),
}));
vi.mock('next-themes', () => ({ useTheme: () => ({ theme: 'light' }) }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mocks.routerPush,
    refresh: mocks.routerRefresh,
  }),
  useParams: () => ({ lang: 'en' }),
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('../withdraw-resubmit-banner', () => ({
  WithdrawResubmitBanner: ({
    onWithdraw,
    onResubmit,
  }: {
    onWithdraw: () => Promise<void>;
    onResubmit: () => Promise<void>;
  }) => {
    mocks.onWithdraw = onWithdraw;
    mocks.onResubmit = onResubmit;
    return <div data-testid="withdraw" />;
  },
}));
vi.mock('../progress-line', () => ({ ProgressLine: () => null }));
vi.mock('../../../governance/components/voter-list', () => ({
  VoterList: () => null,
}));

afterEach(cleanup);

const future = new Date(Date.now() + 86_400_000).toISOString();
const base = {
  unity: 10,
  quorum: 10,
  endTime: future,
  isCheckingExpiration: false,
  onAccept: vi.fn(),
  onReject: vi.fn(),
  documentSlug: 'doc',
  isAuthenticated: true,
  web3SpaceId: 1,
  proposalStatus: 'onVoting',
  proposalCreator: '0xabc' as `0x${string}`,
  label: 'Contribution',
  executed: false,
  expired: false,
  closeUrl: '/en/dho/hypha/agreements',
};

describe('FormVoting withdraw', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.onWithdraw = undefined;
    mocks.onResubmit = undefined;
    mocks.deleteAgreementBySlug.mockResolvedValue({ slug: 'doc' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('leaves the document when on-chain withdraw does not return a result', async () => {
    mocks.withdrawProposal.mockResolvedValue(undefined);
    const { findByText } = render(<FormVoting {...base} />);

    await mocks.onWithdraw?.();

    expect(mocks.deleteAgreementBySlug).not.toHaveBeenCalled();
    expect(mocks.routerPush).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
    expect(await findByText('errorOhSnap')).not.toBeNull();
  });

  it('leaves the document when resubmit withdraw does not return a result', async () => {
    mocks.withdrawProposal.mockResolvedValue(undefined);
    const { findByText } = render(<FormVoting {...base} />);

    await mocks.onResubmit?.();

    expect(mocks.deleteAgreementBySlug).not.toHaveBeenCalled();
    expect(mocks.routerPush).not.toHaveBeenCalled();
    expect(await findByText('errorOhSnap')).not.toBeNull();
  });
});
