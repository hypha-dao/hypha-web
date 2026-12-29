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
