export type CoreContributorResetKind = 'abandon' | 'keep-hash';

export type CoreContributorResetPlan = {
  kind: CoreContributorResetKind;
  retryWait: boolean;
  retryUpload: boolean;
  completeUpload: boolean;
};

/**
 * A wait error means the creation receipt is known to have failed when the
 * mined tx has no DAO `ProposalCreated`, or the node reported a revert.
 * Timeouts and RPC errors are not confirmation — the tx may still be pending.
 */
export function isConfirmedFailedCreationWait(error: unknown): boolean {
  if (error == null) return false;
  const message = error instanceof Error ? error.message : String(error);
  const name = error instanceof Error ? error.name : '';
  if (message.includes('Transaction did not emit ProposalCreated')) {
    return true;
  }
  if (/revert/i.test(name) || /revert/i.test(message)) {
    return true;
  }
  return false;
}

/** True when an in-flight upload still belongs to the live Reset/publish attempt. */
export function isLiveUploadAttempt(started: number, current: number): boolean {
  return started === current;
}

export function planCoreContributorReset({
  waitError,
  createAgreementHash,
  linkedWeb3ProposalId,
  uploadFailed,
  uploadDone,
  hasFilesToRetry,
}: {
  waitError: unknown;
  createAgreementHash: `0x${string}` | string | null | undefined;
  linkedWeb3ProposalId: number | null | undefined;
  uploadFailed: boolean;
  uploadDone: boolean;
  hasFilesToRetry: boolean;
}): CoreContributorResetPlan {
  const submitted = linkedWeb3ProposalId != null || createAgreementHash != null;
  if (!submitted || isConfirmedFailedCreationWait(waitError)) {
    return {
      kind: 'abandon',
      retryWait: false,
      retryUpload: false,
      completeUpload: false,
    };
  }
  return {
    kind: 'keep-hash',
    retryWait: waitError != null,
    retryUpload: uploadFailed && hasFilesToRetry,
    completeUpload: uploadDone,
  };
}
