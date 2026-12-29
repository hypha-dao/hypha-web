import type { z } from 'zod';
import { publicClient } from '../../common/web3/public-client';
import { schemaCreateAgreementFiles } from '../validation';
import { persistedWeb3ProposalIdFrom } from '../web3-proposal-id';
import { requireProposalFromLogs } from './web3/get-proposal-created-event';

export type ProposalMediaFiles = z.infer<typeof schemaCreateAgreementFiles>;

export type PendingPostTxPublish = {
  files: ProposalMediaFiles | null;
  uploadFailed: boolean;
};

export function emptyPendingPostTxPublish(): PendingPostTxPublish {
  return { files: null, uploadFailed: false };
}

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

export const PROPOSAL_TX_REVERTED_MESSAGE =
  'On-chain proposal transaction reverted';

export class ProposalTransactionRevertedError extends Error {
  readonly name = 'ProposalTransactionRevertedError';
  constructor() {
    super(PROPOSAL_TX_REVERTED_MESSAGE);
  }
}

export function isProposalTransactionRevertedError(
  error: unknown,
): error is ProposalTransactionRevertedError {
  return (
    error instanceof ProposalTransactionRevertedError ||
    (error instanceof Error &&
      (error.name === 'ProposalTransactionRevertedError' ||
        error.message === PROPOSAL_TX_REVERTED_MESSAGE))
  );
}

export async function discardUnlinkedDocumentIfReverted({
  error,
  slug,
  deleteAgreementBySlug,
  clearPending,
}: {
  error: unknown;
  slug: string;
  deleteAgreementBySlug: (input: { slug: string }) => Promise<unknown>;
  clearPending: () => void;
}): Promise<boolean> {
  if (!isProposalTransactionRevertedError(error)) {
    return false;
  }
  clearPending();
  try {
    await deleteAgreementBySlug({ slug });
  } catch {
    // Keep the reverted error for the caller.
  }
  return true;
}

export async function runExclusivePostTxPublish<T>({
  inFlight,
  run,
}: {
  inFlight: { current: boolean };
  run: () => Promise<T>;
}): Promise<T | undefined> {
  if (inFlight.current) {
    return;
  }
  inFlight.current = true;
  try {
    return await run();
  } finally {
    inFlight.current = false;
  }
}

export async function readSubmittedProposalReceipt(txHash: `0x${string}`) {
  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
  });
  if (receipt.status === 'reverted') {
    throw new ProposalTransactionRevertedError();
  }
  return receipt;
}

/**
 * Wait for the submitted tx using the hash from `writeContract`, not a SWR
 * mutation keyed on the document slug. A missing ProposalCreated log is an
 * error — never a silent undefined id.
 */
export async function waitForPersistedOnChainProposalId(
  txHash: `0x${string}`,
): Promise<number> {
  const receipt = await readSubmittedProposalReceipt(txHash);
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

/**
 * After a chain tx is submitted, retry must re-upload saved media (if that
 * step failed) and then link — never send a second transaction.
 */
export async function retrySubmittedProposalAfterTx({
  pendingLink,
  pendingFiles,
  upload,
  runLink,
  onUploadStart,
  onUploadComplete,
  onUploadError,
}: {
  pendingLink: PendingOnChainLink;
  pendingFiles: { current: PendingPostTxPublish };
  upload: (files: ProposalMediaFiles, slug: string) => Promise<void>;
  runLink: (pending: PendingOnChainLink) => Promise<unknown>;
  onUploadStart: () => void;
  onUploadComplete: () => void;
  onUploadError: (message: string) => void;
}): Promise<unknown> {
  await readSubmittedProposalReceipt(pendingLink.txHash);
  if (pendingFiles.current.uploadFailed) {
    const files = pendingFiles.current.files;
    if (!files) {
      throw new Error('No saved proposal files to retry upload');
    }
    onUploadStart();
    try {
      await upload(files, pendingLink.slug);
      onUploadComplete();
      pendingFiles.current.uploadFailed = false;
    } catch (error) {
      onUploadError(
        error instanceof Error
          ? error.message
          : 'Failed to save proposal media',
      );
      throw error;
    }
  }
  return runLink(pendingLink);
}
