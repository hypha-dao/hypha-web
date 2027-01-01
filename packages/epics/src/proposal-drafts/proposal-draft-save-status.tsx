'use client';

import { Check, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useProposalDraftSaveStatus } from './save-status';

/** The save state of the open create form's draft. Renders nothing until a save starts. */
export function ProposalDraftSaveStatus() {
  const t = useTranslations('ProposalDrafts');
  const status = useProposalDraftSaveStatus();
  if (status === 'idle') return null;
  return (
    <span
      data-testid="proposal-draft-save-status"
      aria-live="polite"
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-1 text-[11px] font-medium text-neutral-11"
    >
      {status === 'saving' ? (
        <>
          <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />
          {t('saving')}
        </>
      ) : status === 'saved' ? (
        <>
          <Check className="size-3.5 shrink-0 text-success-11" aria-hidden />
          <span className="text-success-11">{t('saved')}</span>
        </>
      ) : (
        <span className="text-error-11">{t('saveFailed')}</span>
      )}
    </span>
  );
}
