import { publicClient } from '../../common/web3/public-client';
import { persistedWeb3ProposalIdFrom } from '../web3-proposal-id';
import { requireProposalFromLogs } from './web3/get-proposal-created-event';

export type PendingOnChainLink = {
  slug: string;
  txHash: `0x${string}`;
};

export function requireSubmittedTxHash(txHash: unknown): `0x${string}` {
  if (
    typeof txHash !== 'string' ||
    !txHash.startsWith('0x') ||
    txHash.length < 3
  ) {
    throw new Error('On-chain proposal transaction did not return a hash');
  }
  return txHash as `0x${string}`;
}

export function shouldNavigateAfterProposalPublish(
  progress: number,
  isError: boolean,
): boolean {
  return progress === 100 && !isError;
}

/**
 * Wait for the submitted tx using the hash from `writeContract`, not a SWR
 * mutation keyed on the document slug. A missing ProposalCreated log is an
 * error — never a silent undefined id.
 */
export async function waitForPersistedOnChainProposalId(
  txHash: `0x${string}`,
): Promise<number> {
  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
  });
  const proposal = requireProposalFromLogs(receipt.logs);
  const proposalId = persistedWeb3ProposalIdFrom(proposal.proposalId);
  if (proposalId == null) {
    throw new Error(
      'Transaction did not emit a persistable ProposalCreated id',
    );
  }
  return proposalId;
}

export async function linkDocumentToOnChainProposal({
  slug,
  txHash,
  updateAgreementBySlug,
}: {
  slug: string;
  txHash: `0x${string}`;
  updateAgreementBySlug: (input: {
    slug: string;
    web3ProposalId: number;
  }) => Promise<unknown>;
}): Promise<unknown> {
  const web3ProposalId = await waitForPersistedOnChainProposalId(txHash);
  return updateAgreementBySlug({ slug, web3ProposalId });
}

export async function linkSubmittedProposalToDocument({
  pending,
  updateAgreementBySlug,
  onStart,
  onComplete,
  onError,
}: {
  pending: PendingOnChainLink;
  updateAgreementBySlug: (input: {
    slug: string;
    web3ProposalId: number;
  }) => Promise<unknown>;
  onStart: () => void;
  onComplete: () => void;
  onError: (message: string) => void;
}): Promise<unknown> {
  onStart();
  try {
    const result = await linkDocumentToOnChainProposal({
      slug: pending.slug,
      txHash: pending.txHash,
      updateAgreementBySlug,
    });
    onComplete();
    return result;
  } catch (error) {
    onError(
      error instanceof Error
        ? error.message
        : 'Failed to link on-chain proposal',
    );
    throw error;
  }
}
