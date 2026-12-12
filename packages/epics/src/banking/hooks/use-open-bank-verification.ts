'use client';

import { useCallback } from 'react';

import { openRequestedKycLink } from '../open-requested-kyc-link';
import type { BankCustomerPublicStatus } from './types';
import { useRequestVerificationLink } from './use-request-verification-link';

/**
 * "Continue verification": opens whichever hosted step is next, terms before the verification
 * form, requesting the link on click. Returns false when there is nothing to open (or the
 * request failed, which keeps the caller's screen as it was).
 */
export function useOpenBankVerification(options: {
  spaceSlug?: string;
  basePath?: string;
}) {
  const { requestVerificationLink } = useRequestVerificationLink(options);

  return useCallback(
    async (
      status: BankCustomerPublicStatus | null | undefined,
    ): Promise<boolean> => {
      if (!status || status.approvalRegistered) {
        return false;
      }

      const kind =
        status.procedures.tos.action?.type === 'request'
          ? status.procedures.tos.action.kind
          : status.procedures.kyc.action?.type === 'request'
          ? status.procedures.kyc.action.kind
          : null;
      if (!kind) {
        return false;
      }

      try {
        const result = await openRequestedKycLink(() =>
          requestVerificationLink(kind),
        );
        return result !== 'nothing_outstanding';
      } catch {
        return false;
      }
    },
    [requestVerificationLink],
  );
}
