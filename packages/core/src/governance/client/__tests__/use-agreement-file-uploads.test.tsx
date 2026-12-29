// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const uploads = vi.hoisted(() => ({
  uploadImage: vi.fn(),
  uploadAttachment: vi.fn(),
}));

const web2 = vi.hoisted(() => ({
  createAgreement: vi.fn(),
  deleteAgreementBySlug: vi.fn(),
  updateAgreementBySlug: vi.fn(),
  resetCreateAgreementMutation: vi.fn(),
  createdAgreement: null as { id?: number; slug?: string | null } | null,
  errorCreateAgreementMutation: null,
}));

const web3 = vi.hoisted(() => ({
  createProposeAContribution: vi.fn(),
  resetCreateProposeAContributionMutation: vi.fn(),
  createdProposeAContribution: null as { proposalId?: number } | null,
  errorCreateProposeAContribution: null as Error | null,
  errorWaitProposeAContributionFromTransaction: null as Error | null,
}));

const waitForTransactionReceipt = vi.hoisted(() => vi.fn());

const link = vi.hoisted(() => ({
  requireSubmittedTxHash: (txHash: unknown) => {
    if (
      typeof txHash !== 'string' ||
      !txHash.startsWith('0x') ||
      txHash.length < 3
    ) {
      throw new Error('On-chain proposal transaction did not return a hash');
    }
    return txHash as `0x${string}`;
  },
  linkSubmittedProposalToDocument: vi.fn(),
}));

vi.mock('../../../assets/client', () => ({
  useImageUpload: () => ({
    upload: uploads.uploadImage,
    isUploading: false,
  }),
  useAttachmentUpload: () => ({
    upload: uploads.uploadAttachment,
    isUploading: false,
  }),
}));

vi.mock('../hooks/useAgreementMutations.web2.rsc', () => ({
  useAgreementMutationsWeb2Rsc: () => web2,
}));

vi.mock('../hooks/useProposeAContributionMutations.web3.rsc', () => ({
  useProposeAContributionMutationsWeb3Rpc: () => web3,
}));

vi.mock('../../../common/web3/public-client', () => ({
  publicClient: {
    waitForTransactionReceipt,
  },
}));

vi.mock('../link-on-chain-proposal', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('../link-on-chain-proposal')
  >();
  return {
    ...actual,
    requireSubmittedTxHash: link.requireSubmittedTxHash,
    linkSubmittedProposalToDocument: link.linkSubmittedProposalToDocument,
  };
});

import { useAgreementFileUploads } from '../hooks/useAgreementFileUploads';
import { useCreateProposeAContributionOrchestrator } from '../hooks/useCreateProposeAContributionOrchestrator';

const leadImage = () => new File(['lead'], 'lead.png', { type: 'image/png' });
const attachment = (name = 'note.pdf') =>
  new File(['note'], name, { type: 'application/pdf' });

const proposal = {
  title: 'Contribution test',
  description: 'Verify silent upload failures stay retryable.',
  creatorId: 7,
  spaceId: 3,
  web3SpaceId: 11,
  recipient: '0xAbCdEf0000000000000000000000000000000001',
  payouts: [
    {
      amount: '1',
      token: '0x0000000000000000000000000000000000000001',
    },
  ],
};

describe('useAgreementFileUploads', () => {
  beforeEach(() => {
    uploads.uploadImage.mockReset();
    uploads.uploadAttachment.mockReset();
  });

  it('throws when a File leadImage upload returns no URL', async () => {
    uploads.uploadImage.mockResolvedValue(undefined);
    const onSuccess = vi.fn();
    const { result } = renderHook(() =>
      useAgreementFileUploads('token', onSuccess),
    );

    await expect(
      result.current.upload({ leadImage: leadImage() }, 'doc-slug'),
    ).rejects.toThrow('Lead image upload did not return a URL');
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('throws when attachment upload result is missing, short, or lacks ufsUrl', async () => {
    const onSuccess = vi.fn();
    const { result } = renderHook(() =>
      useAgreementFileUploads('token', onSuccess),
    );
    const files = { attachments: [attachment()] };

    uploads.uploadAttachment.mockResolvedValueOnce(undefined);
    await expect(result.current.upload(files, 'doc-slug')).rejects.toThrow(
      'Attachment upload did not return a URL for every file',
    );

    uploads.uploadAttachment.mockResolvedValueOnce([]);
    await expect(result.current.upload(files, 'doc-slug')).rejects.toThrow(
      'Attachment upload did not return a URL for every file',
    );

    uploads.uploadAttachment.mockResolvedValueOnce([
      { name: 'note.pdf', ufsUrl: '' },
    ]);
    await expect(result.current.upload(files, 'doc-slug')).rejects.toThrow(
      'Attachment upload did not return a URL for every file',
    );

    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('uploads lead image and attachments when every result has a URL', async () => {
    uploads.uploadImage.mockResolvedValue([
      { ufsUrl: 'https://files.example/lead.png' },
    ]);
    uploads.uploadAttachment.mockResolvedValue([
      { name: 'note.pdf', ufsUrl: 'https://files.example/note.pdf' },
    ]);
    const onSuccess = vi.fn();
    const { result } = renderHook(() =>
      useAgreementFileUploads('token', onSuccess),
    );

    await act(async () => {
      await result.current.upload(
        {
          leadImage: leadImage(),
          attachments: ['https://files.example/kept.pdf', attachment()],
        },
        'doc-slug',
      );
    });

    expect(onSuccess).toHaveBeenCalledWith(
      {
        leadImage: 'https://files.example/lead.png',
        attachments: [
          'https://files.example/kept.pdf',
          { name: 'note.pdf', url: 'https://files.example/note.pdf' },
        ],
      },
      'doc-slug',
    );
  });
});

describe('create contribution when upload resolves without a URL', () => {
  beforeEach(() => {
    uploads.uploadImage.mockReset();
    uploads.uploadAttachment.mockReset();
    web2.createAgreement.mockReset();
    web2.deleteAgreementBySlug.mockReset();
    web2.updateAgreementBySlug.mockReset();
    web2.resetCreateAgreementMutation.mockReset();
    web2.createdAgreement = null;
    web3.createProposeAContribution.mockReset();
    web3.resetCreateProposeAContributionMutation.mockReset();
    web3.createdProposeAContribution = null;
    web3.errorCreateProposeAContribution = null;
    web3.errorWaitProposeAContributionFromTransaction = null;
    link.linkSubmittedProposalToDocument.mockReset();
    waitForTransactionReceipt.mockReset();
    waitForTransactionReceipt.mockResolvedValue({
      status: 'success',
      logs: [],
    });
  });

  it('does not link until a later retry uploads successfully', async () => {
    uploads.uploadImage.mockResolvedValueOnce(undefined);
    uploads.uploadImage.mockResolvedValueOnce([
      { ufsUrl: 'https://files.example/lead.png' },
    ]);
    web2.createAgreement.mockResolvedValue({
      id: 6120,
      slug: 'hypha-energy-contribution',
    });
    web2.createdAgreement = {
      id: 6120,
      slug: 'hypha-energy-contribution',
    };
    web2.updateAgreementBySlug.mockResolvedValue({});
    web3.createProposeAContribution.mockResolvedValue('0xabc');
    link.linkSubmittedProposalToDocument.mockImplementation(
      async ({
        onStart,
        onComplete,
      }: {
        onStart: () => void;
        onComplete: () => void;
      }) => {
        onStart();
        onComplete();
        return {
          slug: 'hypha-energy-contribution',
          web3ProposalId: 6346,
        };
      },
    );

    const { result } = renderHook(() =>
      useCreateProposeAContributionOrchestrator({
        authToken: 'token',
        config: {} as never,
      }),
    );

    const proposalWithLeadImage = {
      ...proposal,
      leadImage: leadImage(),
    };

    await act(async () => {
      await expect(
        result.current.createProposeAContribution(proposalWithLeadImage),
      ).rejects.toThrow('Lead image upload did not return a URL');
    });

    expect(web3.createProposeAContribution).toHaveBeenCalledTimes(1);
    expect(uploads.uploadImage).toHaveBeenCalledTimes(1);
    expect(link.linkSubmittedProposalToDocument).not.toHaveBeenCalled();
    expect(web2.deleteAgreementBySlug).not.toHaveBeenCalled();
    expect(result.current.isError).toBe(true);
    expect(result.current.taskState.UPLOAD_FILES.status).toBe('error');
    expect(result.current.pendingOnChainLink).toEqual({
      slug: 'hypha-energy-contribution',
      txHash: '0xabc',
    });

    await act(async () => {
      await result.current.retryLink();
    });

    expect(web3.createProposeAContribution).toHaveBeenCalledTimes(1);
    expect(uploads.uploadImage).toHaveBeenCalledTimes(2);
    expect(link.linkSubmittedProposalToDocument).toHaveBeenCalledTimes(1);
    expect(result.current.pendingOnChainLink).toBeNull();
    expect(result.current.isError).toBe(false);
    expect(result.current.progress).toBe(100);
  });
});
