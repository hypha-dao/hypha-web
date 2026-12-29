import { beforeEach, describe, expect, it, vi } from 'vitest';

const waitForTransactionReceipt = vi.hoisted(() => vi.fn());

vi.mock('../../../common/web3/public-client', () => ({
  publicClient: {
    waitForTransactionReceipt,
  },
}));

import {
  linkDocumentToOnChainProposal,
  PROPOSAL_TX_REVERTED_MESSAGE,
  requireSubmittedTxHash,
  retrySubmittedProposalAfterTx,
  runExclusivePostTxPublish,
  shouldNavigateAfterProposalPublish,
} from '../link-on-chain-proposal';

describe('requireSubmittedTxHash', () => {
  it('rejects a missing writeContract result so linking cannot start', () => {
    expect(() => requireSubmittedTxHash(undefined)).toThrow(
      'On-chain proposal transaction did not return a hash',
    );
  });

  it('returns the submitted hash', () => {
    expect(requireSubmittedTxHash('0xabc')).toBe('0xabc');
  });
});

describe('shouldNavigateAfterProposalPublish', () => {
  it('does not navigate while the flow is still in progress', () => {
    expect(shouldNavigateAfterProposalPublish(75, false)).toBe(false);
  });

  it('does not navigate on a finished-but-failed flow', () => {
    expect(shouldNavigateAfterProposalPublish(100, true)).toBe(false);
  });

  it('navigates only after every task succeeded', () => {
    expect(shouldNavigateAfterProposalPublish(100, false)).toBe(true);
  });
});

describe('linkDocumentToOnChainProposal', () => {
  const updateAgreementBySlug = vi.fn();

  beforeEach(() => {
    waitForTransactionReceipt.mockReset();
    updateAgreementBySlug.mockReset();
    updateAgreementBySlug.mockResolvedValue({ slug: 'contribution-test' });
  });

  it('does not persist web3ProposalId when the receipt has no ProposalCreated', async () => {
    waitForTransactionReceipt.mockResolvedValue({
      status: 'success',
      logs: [],
    });

    await expect(
      linkDocumentToOnChainProposal({
        slug: 'contribution-test',
        txHash: '0xabc',
        updateAgreementBySlug,
      }),
    ).rejects.toThrow('Transaction did not emit ProposalCreated');

    expect(updateAgreementBySlug).not.toHaveBeenCalled();
  });

  it('treats a reverted receipt as a dedicated error and does not persist', async () => {
    waitForTransactionReceipt.mockResolvedValue({
      status: 'reverted',
      logs: [],
    });

    await expect(
      linkDocumentToOnChainProposal({
        slug: 'contribution-test',
        txHash: '0xabc',
        updateAgreementBySlug,
      }),
    ).rejects.toThrow(PROPOSAL_TX_REVERTED_MESSAGE);

    expect(updateAgreementBySlug).not.toHaveBeenCalled();
  });
});

describe('retrySubmittedProposalAfterTx', () => {
  const pendingLink = {
    slug: 'contribution-test',
    txHash: '0xabc' as const,
  };

  it('re-uploads saved files then links when upload failed', async () => {
    waitForTransactionReceipt.mockResolvedValue({
      status: 'success',
      logs: [],
    });
    const upload = vi.fn().mockResolvedValue(undefined);
    const runLink = vi.fn().mockResolvedValue({ slug: 'contribution-test' });
    const onUploadStart = vi.fn();
    const onUploadComplete = vi.fn();
    const onUploadError = vi.fn();
    const savedFiles = {
      attachments: ['https://example.com/contribution.pdf'],
    };
    const pendingFiles = {
      current: { files: savedFiles, uploadFailed: true },
    };

    await retrySubmittedProposalAfterTx({
      pendingLink,
      pendingFiles,
      upload,
      runLink,
      onUploadStart,
      onUploadComplete,
      onUploadError,
    });

    expect(onUploadStart).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledWith(savedFiles, 'contribution-test');
    expect(onUploadComplete).toHaveBeenCalledTimes(1);
    expect(onUploadError).not.toHaveBeenCalled();
    expect(pendingFiles.current.uploadFailed).toBe(false);
    expect(runLink).toHaveBeenCalledTimes(1);
    expect(runLink).toHaveBeenCalledWith(pendingLink);
  });

  it('does not link when the upload retry fails', async () => {
    waitForTransactionReceipt.mockResolvedValue({
      status: 'success',
      logs: [],
    });
    const upload = vi.fn().mockRejectedValue(new Error('upload failed'));
    const runLink = vi.fn();
    const onUploadError = vi.fn();
    const pendingFiles = {
      current: {
        files: { attachments: ['https://example.com/contribution.pdf'] },
        uploadFailed: true,
      },
    };

    await expect(
      retrySubmittedProposalAfterTx({
        pendingLink,
        pendingFiles,
        upload,
        runLink,
        onUploadStart: vi.fn(),
        onUploadComplete: vi.fn(),
        onUploadError,
      }),
    ).rejects.toThrow('upload failed');

    expect(onUploadError).toHaveBeenCalledWith('upload failed');
    expect(runLink).not.toHaveBeenCalled();
    expect(pendingFiles.current.uploadFailed).toBe(true);
  });

  it('skips upload and only links when upload did not fail', async () => {
    waitForTransactionReceipt.mockResolvedValue({
      status: 'success',
      logs: [],
    });
    const upload = vi.fn();
    const runLink = vi.fn().mockResolvedValue({ slug: 'contribution-test' });
    const pendingFiles = {
      current: {
        files: { attachments: ['https://example.com/a.pdf'] },
        uploadFailed: false,
      },
    };

    await retrySubmittedProposalAfterTx({
      pendingLink,
      pendingFiles,
      upload,
      runLink,
      onUploadStart: vi.fn(),
      onUploadComplete: vi.fn(),
      onUploadError: vi.fn(),
    });

    expect(upload).not.toHaveBeenCalled();
    expect(runLink).toHaveBeenCalledTimes(1);
  });

  it('checks the receipt before re-uploading files and skips upload on revert', async () => {
    waitForTransactionReceipt.mockResolvedValue({
      status: 'reverted',
      logs: [],
    });
    const upload = vi.fn();
    const runLink = vi.fn();
    const pendingFiles = {
      current: {
        files: { attachments: ['https://example.com/contribution.pdf'] },
        uploadFailed: true,
      },
    };

    await expect(
      retrySubmittedProposalAfterTx({
        pendingLink,
        pendingFiles,
        upload,
        runLink,
        onUploadStart: vi.fn(),
        onUploadComplete: vi.fn(),
        onUploadError: vi.fn(),
      }),
    ).rejects.toThrow(PROPOSAL_TX_REVERTED_MESSAGE);

    expect(upload).not.toHaveBeenCalled();
    expect(runLink).not.toHaveBeenCalled();
  });
});

describe('runExclusivePostTxPublish', () => {
  it('no-ops while the guard is held', async () => {
    const inFlight = { current: true };
    const run = vi.fn().mockResolvedValue('ran');

    await expect(
      runExclusivePostTxPublish({ inFlight, run }),
    ).resolves.toBeUndefined();

    expect(run).not.toHaveBeenCalled();
    expect(inFlight.current).toBe(true);
  });

  it('runs and releases the guard', async () => {
    const inFlight = { current: false };
    const run = vi.fn().mockResolvedValue('ran');

    await expect(runExclusivePostTxPublish({ inFlight, run })).resolves.toBe(
      'ran',
    );

    expect(run).toHaveBeenCalledTimes(1);
    expect(inFlight.current).toBe(false);
  });
});
