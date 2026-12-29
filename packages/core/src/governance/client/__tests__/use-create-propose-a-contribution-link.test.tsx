// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

const files = vi.hoisted(() => ({
  upload: vi.fn(),
  hasMedia: false,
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

vi.mock('../hooks/useAgreementFileUploads', () => ({
  useAgreementFileUploads: () => ({ upload: files.upload }),
  agreementHasMediaToUpload: () => files.hasMedia,
  agreementMediaUpdate: (uploaded: unknown) => uploaded ?? {},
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

import { ProposalTransactionRevertedError } from '../link-on-chain-proposal';
import { useCreateProposeAContributionOrchestrator } from '../hooks/useCreateProposeAContributionOrchestrator';

const proposal = {
  title: 'Contribution test',
  description: 'Verify the contribution publish flow.',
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

describe('create contribution after an on-chain proposal', () => {
  beforeEach(() => {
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
    files.hasMedia = false;
    files.upload.mockReset();
    files.upload.mockResolvedValue(undefined);
    waitForTransactionReceipt.mockReset();
    waitForTransactionReceipt.mockResolvedValue({
      status: 'success',
      logs: [],
    });
  });

  it('does not persist web3ProposalId until the on-chain id exists', async () => {
    web2.createAgreement.mockResolvedValue({
      id: 6120,
      slug: 'hypha-energy-contribution',
    });
    web2.createdAgreement = {
      id: 6120,
      slug: 'hypha-energy-contribution',
    };
    web3.createProposeAContribution.mockResolvedValue('0xabc');
    let finishLink: (value: unknown) => void = () => undefined;
    link.linkSubmittedProposalToDocument.mockImplementation(
      ({
        onStart,
        onComplete,
      }: {
        onStart: () => void;
        onComplete: () => void;
      }) =>
        new Promise((resolve) => {
          onStart();
          finishLink = (value: unknown) => {
            onComplete();
            resolve(value);
          };
        }),
    );

    const { result } = renderHook(() =>
      useCreateProposeAContributionOrchestrator({
        authToken: 'token',
        config: {} as never,
      }),
    );

    let createDone = false;
    await act(async () => {
      const pending = result.current.createProposeAContribution(proposal);
      void pending.then(() => {
        createDone = true;
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(web3.createProposeAContribution).toHaveBeenCalledTimes(1);
    expect(link.linkSubmittedProposalToDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        pending: {
          slug: 'hypha-energy-contribution',
          txHash: '0xabc',
        },
      }),
    );
    expect(createDone).toBe(false);
    expect(result.current.progress).toBeLessThan(100);

    await act(async () => {
      finishLink({ slug: 'hypha-energy-contribution', web3ProposalId: 6346 });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(createDone).toBe(true);
    expect(result.current.isError).toBe(false);
    expect(result.current.progress).toBe(100);
  });

  it('surfaces a missing ProposalCreated wait error and does not count as success', async () => {
    web2.createAgreement.mockResolvedValue({
      id: 6120,
      slug: 'hypha-energy-contribution',
    });
    web2.createdAgreement = {
      id: 6120,
      slug: 'hypha-energy-contribution',
    };
    web3.createProposeAContribution.mockResolvedValue('0xabc');
    link.linkSubmittedProposalToDocument.mockImplementation(
      async ({ onError }: { onError: (message: string) => void }) => {
        onError('Transaction did not emit ProposalCreated');
        throw new Error('Transaction did not emit ProposalCreated');
      },
    );

    const { result } = renderHook(() =>
      useCreateProposeAContributionOrchestrator({
        authToken: 'token',
        config: {} as never,
      }),
    );

    await act(async () => {
      await expect(
        result.current.createProposeAContribution(proposal),
      ).rejects.toThrow('Transaction did not emit ProposalCreated');
    });

    expect(result.current.isError).toBe(true);
    expect(result.current.progress).toBeLessThan(100);
    expect(web2.deleteAgreementBySlug).not.toHaveBeenCalled();
    expect(result.current.pendingOnChainLink).toEqual({
      slug: 'hypha-energy-contribution',
      txHash: '0xabc',
    });
  });

  it('retries the link from the submitted hash without a new on-chain transaction', async () => {
    web2.createAgreement.mockResolvedValue({
      id: 6120,
      slug: 'hypha-energy-contribution',
    });
    web2.createdAgreement = {
      id: 6120,
      slug: 'hypha-energy-contribution',
    };
    web3.createProposeAContribution.mockResolvedValue('0xabc');
    link.linkSubmittedProposalToDocument.mockImplementationOnce(
      async ({ onError }: { onError: (message: string) => void }) => {
        onError('Transaction did not emit ProposalCreated');
        throw new Error('Transaction did not emit ProposalCreated');
      },
    );
    link.linkSubmittedProposalToDocument.mockImplementationOnce(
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

    await act(async () => {
      await expect(
        result.current.createProposeAContribution(proposal),
      ).rejects.toThrow('Transaction did not emit ProposalCreated');
    });

    await act(async () => {
      await result.current.retryLink();
    });

    expect(web3.createProposeAContribution).toHaveBeenCalledTimes(1);
    expect(link.linkSubmittedProposalToDocument).toHaveBeenCalledTimes(2);
    expect(link.linkSubmittedProposalToDocument).toHaveBeenLastCalledWith(
      expect.objectContaining({
        pending: {
          slug: 'hypha-energy-contribution',
          txHash: '0xabc',
        },
      }),
    );
    expect(result.current.pendingOnChainLink).toBeNull();
    expect(result.current.isError).toBe(false);
    expect(result.current.progress).toBe(100);
  });

  it('still removes the Web2 agreement when no transaction was submitted', async () => {
    web2.createAgreement.mockResolvedValue({
      id: 44,
      slug: 'contribution-test-proposal',
    });
    web2.deleteAgreementBySlug.mockResolvedValue(undefined);
    web3.createProposeAContribution.mockRejectedValue(
      new Error('wallet rejected'),
    );
    const { result } = renderHook(() =>
      useCreateProposeAContributionOrchestrator({
        authToken: 'token',
        config: {} as never,
      }),
    );

    await act(async () => {
      await expect(
        result.current.createProposeAContribution(proposal),
      ).rejects.toThrow('wallet rejected');
    });

    expect(web2.deleteAgreementBySlug).toHaveBeenCalledWith({
      slug: 'contribution-test-proposal',
    });
    expect(link.linkSubmittedProposalToDocument).not.toHaveBeenCalled();
  });

  it('retries file upload after a submitted tx, then links, without a second transaction', async () => {
    files.hasMedia = true;
    files.upload.mockRejectedValueOnce(new Error('upload failed'));
    files.upload.mockResolvedValueOnce(undefined);
    web2.createAgreement.mockResolvedValue({
      id: 6120,
      slug: 'hypha-energy-contribution',
    });
    web2.createdAgreement = {
      id: 6120,
      slug: 'hypha-energy-contribution',
    };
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

    const proposalWithFiles = {
      ...proposal,
      attachments: ['https://example.com/contribution.pdf'],
    };

    await act(async () => {
      await expect(
        result.current.createProposeAContribution(proposalWithFiles),
      ).rejects.toThrow('upload failed');
    });

    expect(web3.createProposeAContribution).toHaveBeenCalledTimes(1);
    expect(files.upload).toHaveBeenCalledTimes(1);
    expect(link.linkSubmittedProposalToDocument).not.toHaveBeenCalled();
    expect(web2.deleteAgreementBySlug).not.toHaveBeenCalled();
    expect(result.current.isError).toBe(true);
    expect(result.current.progress).toBeLessThan(100);
    expect(result.current.taskState.UPLOAD_FILES.status).toBe('error');
    expect(result.current.pendingOnChainLink).toEqual({
      slug: 'hypha-energy-contribution',
      txHash: '0xabc',
    });

    await act(async () => {
      await result.current.retryLink();
    });

    expect(web3.createProposeAContribution).toHaveBeenCalledTimes(1);
    expect(files.upload).toHaveBeenCalledTimes(2);
    expect(files.upload).toHaveBeenLastCalledWith(
      expect.objectContaining({
        attachments: ['https://example.com/contribution.pdf'],
      }),
      'hypha-energy-contribution',
    );
    expect(link.linkSubmittedProposalToDocument).toHaveBeenCalledTimes(1);
    expect(result.current.pendingOnChainLink).toBeNull();
    expect(result.current.isError).toBe(false);
    expect(result.current.progress).toBe(100);
  });

  it('does not treat a background receipt-watcher error as publish failure', async () => {
    web2.createAgreement.mockResolvedValue({
      id: 6120,
      slug: 'hypha-energy-contribution',
    });
    web2.createdAgreement = {
      id: 6120,
      slug: 'hypha-energy-contribution',
    };
    web3.createProposeAContribution.mockResolvedValue('0xabc');
    web3.errorWaitProposeAContributionFromTransaction = new Error(
      'stale receipt watcher',
    );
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

    await act(async () => {
      await result.current.createProposeAContribution(proposal);
    });

    expect(result.current.isError).toBe(false);
    expect(result.current.progress).toBe(100);
    expect(web3.createProposeAContribution).toHaveBeenCalledTimes(1);
  });

  it('no-ops retryLink while the original post-submission publish is still running', async () => {
    files.hasMedia = true;
    let finishUpload: (value?: unknown) => void = () => undefined;
    files.upload.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishUpload = resolve;
        }),
    );
    web2.createAgreement.mockResolvedValue({
      id: 6120,
      slug: 'hypha-energy-contribution',
    });
    web2.createdAgreement = {
      id: 6120,
      slug: 'hypha-energy-contribution',
    };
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

    const proposalWithFiles = {
      ...proposal,
      attachments: ['https://example.com/contribution.pdf'],
    };

    let createPromise: Promise<unknown> = Promise.resolve();
    await act(async () => {
      createPromise =
        result.current.createProposeAContribution(proposalWithFiles);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(files.upload).toHaveBeenCalledTimes(1);
    expect(link.linkSubmittedProposalToDocument).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.retryLink();
    });

    expect(files.upload).toHaveBeenCalledTimes(1);
    expect(link.linkSubmittedProposalToDocument).not.toHaveBeenCalled();

    await act(async () => {
      finishUpload();
      await createPromise;
    });

    expect(link.linkSubmittedProposalToDocument).toHaveBeenCalledTimes(1);
    expect(web3.createProposeAContribution).toHaveBeenCalledTimes(1);
    expect(result.current.progress).toBe(100);
  });

  it('clears pending state and deletes the document when the receipt reverts', async () => {
    web2.createAgreement.mockResolvedValue({
      id: 6120,
      slug: 'hypha-energy-contribution',
    });
    web2.createdAgreement = {
      id: 6120,
      slug: 'hypha-energy-contribution',
    };
    web2.deleteAgreementBySlug.mockResolvedValue(undefined);
    web3.createProposeAContribution.mockResolvedValue('0xabc');
    link.linkSubmittedProposalToDocument.mockImplementation(
      async ({ onError }: { onError: (message: string) => void }) => {
        const error = new ProposalTransactionRevertedError();
        onError(error.message);
        throw error;
      },
    );

    const { result } = renderHook(() =>
      useCreateProposeAContributionOrchestrator({
        authToken: 'token',
        config: {} as never,
      }),
    );

    await act(async () => {
      await expect(
        result.current.createProposeAContribution(proposal),
      ).rejects.toThrow(ProposalTransactionRevertedError);
    });

    expect(web2.deleteAgreementBySlug).toHaveBeenCalledWith({
      slug: 'hypha-energy-contribution',
    });
    expect(result.current.pendingOnChainLink).toBeNull();
    expect(result.current.isError).toBe(true);
    expect(result.current.progress).toBeLessThan(100);
    expect(web3.createProposeAContribution).toHaveBeenCalledTimes(1);
  });
});
