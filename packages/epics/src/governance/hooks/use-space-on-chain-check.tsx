'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import { isOnChainSpaceId } from '@hypha-platform/core/client';

/**
 * Form-side check that every Space a proposal needs is set up on chain.
 * Render `spaceOnChainError` next to the submit button.
 */
export function useSpaceOnChainCheck() {
  const tAgreementFlow = useTranslations('AgreementFlow');
  const [failed, setFailed] = React.useState(false);

  const ensureSpaceOnChain = (...web3SpaceIds: unknown[]): boolean => {
    const isReady = web3SpaceIds.every(isOnChainSpaceId);
    setFailed(!isReady);
    return isReady;
  };

  const spaceOnChainError = failed ? (
    <div role="alert" className="text-error-11 text-2 font-medium">
      {tAgreementFlow('spaceNotOnChain')}
    </div>
  ) : null;

  return { ensureSpaceOnChain, spaceOnChainError };
}
