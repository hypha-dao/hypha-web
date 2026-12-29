'use client';

import { Button } from '@hypha-platform/ui';
import { useTranslations } from 'next-intl';
import type { PendingOnChainLink } from '@hypha-platform/core/client';

export function ProposalPublishStatusMessage({
  isError,
  pendingOnChainLink,
  currentAction,
  onReset,
  onRetryLink,
}: {
  isError: boolean;
  pendingOnChainLink: PendingOnChainLink | null;
  currentAction?: React.ReactNode;
  onReset: () => void;
  onRetryLink: () => void | Promise<unknown>;
}) {
  const tSpaces = useTranslations('Spaces');
  const tAgreementFlow = useTranslations('AgreementFlow');

  if (!isError) {
    return <div>{currentAction}</div>;
  }

  if (pendingOnChainLink) {
    return (
      <div className="flex flex-col gap-2">
        <div>{tAgreementFlow('loadingBackdrop.txSubmittedNotLinked')}</div>
        <Button
          type="button"
          onClick={() => {
            void Promise.resolve(onRetryLink()).catch(() => {});
          }}
        >
          {tAgreementFlow('loadingBackdrop.retryLink')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <div>{tSpaces('errorOhSnap')}</div>
      <Button type="button" onClick={onReset}>
        {tSpaces('reset')}
      </Button>
    </div>
  );
}
