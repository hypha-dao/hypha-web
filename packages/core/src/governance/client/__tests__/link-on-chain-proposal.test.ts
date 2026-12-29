import { beforeEach, describe, expect, it, vi } from 'vitest';

const waitForTransactionReceipt = vi.hoisted(() => vi.fn());

vi.mock('../../../common/web3/public-client', () => ({
  publicClient: {
    waitForTransactionReceipt,
  },
}));

import {
  linkDocumentToOnChainProposal,
  requireSubmittedTxHash,
  retrySubmittedProposalAfterTx,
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
    waitForTransactionReceipt.mockResolvedValue({ logs: [] });

    await expect(
      linkDocumentToOnChainProposal({
        slug: 'contribution-test',
        txHash: '0xabc',
        updateAgreementBySlug,
      }),
    ).rejects.toThrow('Transaction did not emit ProposalCreated');

    expect(updateAgreementBySlug).not.toHaveBeenCalled();
  });
});

describe('retrySubmittedProposalAfterTx', () => {
  const pendingLink = {
    slug: 'contribution-test',
    txHash: '0xabc' as const,
  };

  it('re-uploads saved files then links when upload failed', async () => {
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
});
