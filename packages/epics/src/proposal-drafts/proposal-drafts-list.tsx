'use client';

import React from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  getProposalDraftType,
  isProposalDraftTypeKey,
  proposalDraftResumeHref,
  type ProposalDraftListItem,
} from '@hypha-platform/core/client';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@hypha-platform/ui';
import { formatRelativeTimeShort } from '../common/format-relative-time-short';
import { deleteProposalDraftRequest } from './requests';
import { useMyProposalDrafts } from './use-my-proposal-drafts';

type ProposalDraftsListProps = {
  spaceSlug: string;
  lang: string;
};

/**
 * The signed-in person's own proposal drafts in a space: open one to go on with it, or delete
 * it. Renders nothing when there are none.
 */
export function ProposalDraftsList({
  spaceSlug,
  lang,
}: ProposalDraftsListProps) {
  const t = useTranslations('ProposalDrafts');
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { getAccessToken } = useAuthentication();
  const { drafts, refresh } = useMyProposalDrafts(spaceSlug);
  const [draftToDelete, setDraftToDelete] = React.useState<number | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);

  const typeLabel = (draft: ProposalDraftListItem) => {
    if (!isProposalDraftTypeKey(draft.proposalType)) return '';
    const type = getProposalDraftType(draft.proposalType);
    return tAgreementFlow.has(type.labelKey)
      ? tAgreementFlow(type.labelKey)
      : type.label;
  };

  const confirmDelete = async () => {
    if (draftToDelete === null) return;
    const draftId = draftToDelete;
    setDraftToDelete(null);
    setDeleteError(null);
    const previous = drafts;
    // Out of the list at once; back in it if the server did not remove it.
    void refresh(
      previous.filter((draft) => draft.id !== draftId),
      { revalidate: false },
    );
    const removed = await deleteProposalDraftRequest({
      spaceSlug,
      draftId,
      getAccessToken,
    }).catch(() => false);
    if (!removed) setDeleteError(t('deleteFailed'));
    void refresh();
  };

  if (drafts.length === 0 && !deleteError) return null;

  return (
    <div className="space-y-2" data-testid="proposal-drafts-list">
      <h2 className="text-1 font-medium uppercase tracking-[0.12em] text-neutral-11">
        {t('title')}
      </h2>
      {deleteError ? (
        <p role="alert" className="text-xs text-error-11">
          {deleteError}
        </p>
      ) : null}
      {drafts.map((draft) => {
        const label = typeLabel(draft);
        return (
          <div
            key={draft.id}
            data-testid={`proposal-draft-${draft.id}`}
            className="flex flex-wrap items-center justify-between gap-3 border border-border bg-background px-4 py-3"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
                {draft.title.trim() || t('untitled')}
              </p>
              <p className="text-xs text-neutral-11">
                {label}
                {label ? ' · ' : ''}
                {t('edited', {
                  when: formatRelativeTimeShort(draft.updatedAt),
                })}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button asChild variant="outline" className="rounded-none">
                <Link
                  href={proposalDraftResumeHref(
                    lang,
                    spaceSlug,
                    draft.proposalType,
                    draft.id,
                  )}
                  data-testid={`continue-proposal-draft-${draft.id}`}
                >
                  {t('continue')}
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                colorVariant="neutral"
                className="rounded-none"
                onClick={() => setDraftToDelete(draft.id)}
                data-testid={`delete-proposal-draft-${draft.id}`}
              >
                {t('delete')}
              </Button>
            </div>
          </div>
        );
      })}

      <Dialog
        open={draftToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setDraftToDelete(null);
        }}
      >
        <DialogContent
          hideCloseButton
          className="max-w-[480px] rounded-none border border-border bg-background p-6"
        >
          <div className="space-y-4">
            <DialogTitle className="font-display text-[18px] font-bold text-foreground">
              {t('deleteTitle')}
            </DialogTitle>
            <DialogDescription className="text-[13px] leading-relaxed text-neutral-11">
              {t('deleteBody')}
            </DialogDescription>
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                colorVariant="neutral"
                className="rounded-none"
                onClick={() => setDraftToDelete(null)}
              >
                {t('cancel')}
              </Button>
              <Button
                type="button"
                className="bg-foreground text-background hover:bg-foreground/90"
                onClick={() => void confirmDelete()}
                data-space-danger=""
                data-testid="confirm-delete-proposal-draft"
              >
                {t('deleteConfirm')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
