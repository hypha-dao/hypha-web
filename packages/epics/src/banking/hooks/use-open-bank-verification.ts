'use client';

import { useCallback } from 'react';

import { openRequestedKycLink } from '../open-requested-kyc-link';
import type { BankCustomerPublicStatus } from './types';
import { useRequestVerificationLink } from './use-request-verification-link';

/**
 * "Continue verification": opens whichever hosted step is next, terms before the verification
 * form, requesting the link on click. Resolves to `opened`, `nothing_outstanding`, or `failed`
 * when the link request failed (the popup is closed; the caller shows a retry message).
 */
export type OpenBankVerificationResult =
  | 'opened'
  | 'nothing_outstanding'
  | 'failed';

export function useOpenBankVerification(options: {
  spaceSlug?: string;
  basePath?: string;
}) {
  const { requestVerificationLink } = useRequestVerificationLink(options);

  return useCallback(
    async (
      status: BankCustomerPublicStatus | null | undefined,
    ): Promise<OpenBankVerificationResult> => {
      if (!status || status.approvalRegistered) {
        return 'nothing_outstanding';
      }

      const kind =
        status.procedures.tos.action?.type === 'request'
          ? status.procedures.tos.action.kind
          : status.procedures.kyc.action?.type === 'request'
          ? status.procedures.kyc.action.kind
          : null;
      if (!kind) {
        return 'nothing_outstanding';
      }

      try {
        const result = await openRequestedKycLink(() =>
          requestVerificationLink(kind),
        );
        return result === 'nothing_outstanding'
          ? 'nothing_outstanding'
          : 'opened';
      } catch {
        return 'failed';
      }
    },
    [requestVerificationLink],
  );
}
