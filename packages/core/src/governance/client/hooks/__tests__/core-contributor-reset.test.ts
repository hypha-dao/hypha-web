import { describe, expect, it } from 'vitest';
import {
  isConfirmedFailedCreationWait,
  isLiveUploadAttempt,
  planCoreContributorReset,
} from '../core-contributor-reset';

const HASH =
  '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

describe('isConfirmedFailedCreationWait', () => {
  it('treats a mined receipt with no ProposalCreated as failed', () => {
    expect(
      isConfirmedFailedCreationWait(
        new Error('Transaction did not emit ProposalCreated'),
      ),
    ).toBe(true);
  });

  it('treats a reverted receipt as failed', () => {
    const error = new Error('Execution reverted');
    error.name = 'TransactionReceiptRevertedError';
    expect(isConfirmedFailedCreationWait(error)).toBe(true);
  });

  it('does not treat a timeout as a confirmed failure', () => {
    const error = new Error(
      `Timed out while waiting for transaction with hash ${HASH}`,
    );
    error.name = 'WaitForTransactionReceiptTimeoutError';
    expect(isConfirmedFailedCreationWait(error)).toBe(false);
  });

  it('does not treat an RPC error as a confirmed failure', () => {
    expect(
      isConfirmedFailedCreationWait(new Error('HTTP request failed')),
    ).toBe(false);
  });
});

describe('planCoreContributorReset', () => {
  it('abandons the attempt when there is no creation hash', () => {
    expect(
      planCoreContributorReset({
        waitError: undefined,
        createAgreementHash: null,
        linkedWeb3ProposalId: null,
        uploadFailed: false,
        uploadDone: false,
        hasFilesToRetry: false,
      }),
    ).toEqual({
      kind: 'abandon',
      retryWait: false,
      retryUpload: false,
      completeUpload: false,
    });
  });

  it('abandons a confirmed failed receipt and clears the hash', () => {
    expect(
      planCoreContributorReset({
        waitError: new Error('Transaction did not emit ProposalCreated'),
        createAgreementHash: HASH,
        linkedWeb3ProposalId: null,
        uploadFailed: true,
        uploadDone: false,
        hasFilesToRetry: true,
      }).kind,
    ).toBe('abandon');
  });

  it('keeps the hash and retries the receipt wait after a timeout', () => {
    const error = new Error(
      `Timed out while waiting for transaction with hash ${HASH}`,
    );
    error.name = 'WaitForTransactionReceiptTimeoutError';
    expect(
      planCoreContributorReset({
        waitError: error,
        createAgreementHash: HASH,
        linkedWeb3ProposalId: null,
        uploadFailed: false,
        uploadDone: true,
        hasFilesToRetry: false,
      }),
    ).toEqual({
      kind: 'keep-hash',
      retryWait: true,
      retryUpload: false,
      completeUpload: true,
    });
  });

  it('retries a failed upload from the preserved files', () => {
    expect(
      planCoreContributorReset({
        waitError: undefined,
        createAgreementHash: HASH,
        linkedWeb3ProposalId: null,
        uploadFailed: true,
        uploadDone: false,
        hasFilesToRetry: true,
      }),
    ).toEqual({
      kind: 'keep-hash',
      retryWait: false,
      retryUpload: true,
      completeUpload: false,
    });
  });

  it('ignores upload completion from an older attempt after abandon', () => {
    let attempt = 0;
    const started = attempt;
    attempt += 1;
    expect(isLiveUploadAttempt(started, attempt)).toBe(false);
    expect(isLiveUploadAttempt(attempt, attempt)).toBe(true);
  });

  it('does not restore a failed upload when there are no files to retry', () => {
    expect(
      planCoreContributorReset({
        waitError: undefined,
        createAgreementHash: HASH,
        linkedWeb3ProposalId: null,
        uploadFailed: true,
        uploadDone: false,
        hasFilesToRetry: false,
      }).retryUpload,
    ).toBe(false);
  });
});
