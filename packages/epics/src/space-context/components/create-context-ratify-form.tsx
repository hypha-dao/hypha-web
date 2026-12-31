'use client';

import { useForm } from 'react-hook-form';
import {
  schemaRatifyContextForm,
  SPACE_CONTEXT_DOCUMENT_LABEL,
  buildProposalMarkdown,
  canLinkCompassSectionsToProposal,
  isProposableSection,
  type SpaceContextSectionKey,
  type SpaceContextSectionRecord,
  useMe,
  useJwt,
  useCreateAgreementOrchestrator,
} from '@hypha-platform/core/client';
import {
  Badge,
  Button,
  Checkbox,
  Form,
  RequirementMark,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import React from 'react';
import { useConfig } from 'wagmi';
import { z } from 'zod';
import { useTranslations } from 'next-intl';
import { SpaceLoadingBackdrop } from '../../spaces/components/space-loading-backdrop';
import { CreateAgreementBaseFields } from '../../agreements';
import { useLocalizedProposalResolver } from '../../governance/hooks/use-localized-proposal-resolver';
import {
  useResubmitProposalData,
  useScrollToErrors,
  useSyncProposalFormIds,
} from '../../hooks';
import { getResubmitPayloadForTemplate } from '../../utils/resubmit-proposal-template';
import {
  proposeSpaceContextSectionsRequest,
  useSpaceContext,
} from '../hooks/use-space-context';
import { localizedSpaceContextSectionTitle } from '../section-title';
import { SpaceContextStatusChip } from './space-context-status-chip';
import { agreementNumber } from './agreement-number';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  useProposalDraftAutosave,
  useProposalDraftDefaults,
  useResumedProposalDraft,
} from '../../proposal-drafts/use-proposal-draft';

const FIELD_LABEL_CLASS = 'text-sm font-medium text-foreground';

const formSchema = schemaRatifyContextForm;
type FormValues = z.infer<typeof formSchema>;

function sectionMeta(
  section: SpaceContextSectionRecord,
  t: ReturnType<typeof useTranslations<'SpaceContext'>>,
): string {
  if (section.status === 'proposed') {
    return t('proposeForm.alreadyVoting', {
      agreement: agreementNumber(
        section.proposalWeb3Id,
        section.proposalDocumentId,
      ),
    });
  }
  if (section.pendingChange === 'remove') return t('proposeForm.removeSection');
  if (section.status === 'ratified' && section.pendingChange !== 'add') {
    const agreement = agreementNumber(
      section.ratifiedWeb3Id,
      section.ratifiedDocumentId,
    );
    return section.hasDraftChanges
      ? t('proposeForm.ratifiedAmend', { agreement })
      : t('proposeForm.ratifiedUnchanged', { agreement });
  }
  if (!section.markdown.trim()) return t('proposeForm.noDraft');
  const parts = [
    section.pendingChange === 'add'
      ? t('proposeForm.addSection')
      : t('proposeForm.draftVersion', { version: section.version }),
  ];
  if (section.contributorCount > 1) {
    parts.push(t('card.contributors', { count: section.contributorCount }));
  } else if (section.lastEditorName) {
    parts.push(section.lastEditorName);
  }
  return parts.join(' · ');
}

function ratifyContextResubmitMatchesSpace(
  restored: Record<string, unknown> | null,
  spaceId: number | null | undefined,
  spaceSlug: string,
): boolean {
  if (!restored) return false;
  const originatingId = restored.spaceContextSpaceId;
  if (typeof originatingId === 'number' && typeof spaceId === 'number') {
    return originatingId === spaceId;
  }
  const originatingSlug = restored.spaceContextSpaceSlug;
  if (typeof originatingSlug === 'string' && originatingSlug.length > 0) {
    return originatingSlug === spaceSlug;
  }
  return false;
}

function ratifyContextResubmitHasTitle(
  restored: Record<string, unknown> | null,
): boolean {
  return typeof restored?.title === 'string';
}

export function CreateContextRatifyForm({
  spaceId,
  web3SpaceId,
  spaceSlug,
  successfulUrl,
  backUrl,
  closeUrl,
}: {
  spaceId: number | undefined | null;
  web3SpaceId: number | undefined | null;
  spaceSlug: string;
  successfulUrl: string;
  backUrl?: string;
  closeUrl?: string;
}) {
  const t = useTranslations('SpaceContext');
  const tAgreementFlow = useTranslations('AgreementFlow');
  const tSpaces = useTranslations('Spaces');
  const searchParams = useSearchParams();
  const { person } = useMe();
  const { jwt } = useJwt();
  const { getAccessToken } = useAuthentication();
  const config = useConfig();
  const { overview, error, refresh } = useSpaceContext(spaceSlug);
  const {
    createAgreement,
    reset,
    currentAction,
    isError,
    isPending,
    progress,
    agreement,
    taskState,
  } = useCreateAgreementOrchestrator({
    authToken: jwt,
    config,
  });
  const resolver = useLocalizedProposalResolver(formSchema, tAgreementFlow);
  const formRef = React.useRef<HTMLFormElement>(null);
  const preselected = React.useMemo(() => {
    const raw = searchParams.get('sections') ?? '';
    return raw
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  }, [searchParams]);

  const selectable = (overview?.sections ?? []).filter(isProposableSection);
  const [selected, setSelected] = React.useState<SpaceContextSectionKey[]>([]);
  const initializedRef = React.useRef(false);
  // A resumed draft keeps its own title and text, and the sections it was written for.
  const resumedDraft = useResumedProposalDraft('ratify-context');
  const draftSectionKeys = resumedDraft?.payload.sectionKeys;
  const titleTouchedRef = React.useRef(Boolean(resumedDraft));
  const generatedDescriptionRef = React.useRef<string | null>(null);
  const linkedRef = React.useRef(false);
  const submittedSectionKeysRef = React.useRef<SpaceContextSectionKey[] | null>(
    null,
  );
  const [linkError, setLinkError] = React.useState(false);

  React.useEffect(() => {
    if (initializedRef.current || !overview) return;
    initializedRef.current = true;
    const fromDraft = Array.isArray(draftSectionKeys)
      ? selectable
          .map((section) => section.sectionKey)
          .filter((key) => draftSectionKeys.includes(key))
      : [];
    const fromQuery = selectable
      .map((section) => section.sectionKey)
      .filter((key) => preselected.includes(key));
    setSelected(
      fromDraft.length > 0
        ? fromDraft
        : fromQuery.length > 0
        ? fromQuery
        : selectable.map((section) => section.sectionKey),
    );
  }, [overview, preselected, selectable, draftSectionKeys]);

  React.useEffect(() => {
    if (!initializedRef.current || !overview) return;
    const proposable = new Set(
      overview.sections
        .filter(isProposableSection)
        .map((section) => section.sectionKey),
    );
    setSelected((current) => {
      const next = current.filter((key) => proposable.has(key));
      return next.length === current.length ? current : next;
    });
  }, [overview]);

  const form = useForm<FormValues>({
    resolver,
    defaultValues: useProposalDraftDefaults('ratify-context', {
      title: '',
      description: '',
      spaceId: spaceId ?? undefined,
      creatorId: person?.id,
    }),
  });

  const { resubmitKey } = useResubmitProposalData(
    form,
    spaceId,
    person?.id,
    'ratify-context',
  );

  useScrollToErrors(form, formRef);
  useSyncProposalFormIds(form, { creatorId: person?.id, spaceId });
  useProposalDraftAutosave(
    form,
    'ratify-context',
    progress === 100 && !isError,
    initializedRef.current ? { sectionKeys: selected } : undefined,
  );

  React.useEffect(() => {
    const restored = getResubmitPayloadForTemplate('ratify-context');
    if (!ratifyContextResubmitMatchesSpace(restored, spaceId, spaceSlug)) {
      return;
    }
    if (typeof restored?.title === 'string' && restored.title) {
      titleTouchedRef.current = true;
    }
  }, [spaceId, spaceSlug]);

  React.useEffect(() => {
    if (!resubmitKey) return;
    const restored = getResubmitPayloadForTemplate('ratify-context');
    if (!ratifyContextResubmitMatchesSpace(restored, spaceId, spaceSlug)) {
      return;
    }
    if (ratifyContextResubmitHasTitle(restored)) {
      titleTouchedRef.current = true;
    }
  }, [resubmitKey, spaceId, spaceSlug]);

  React.useEffect(() => {
    const subscription = form.watch((_values, info) => {
      if (info?.type !== 'change') return;
      if (info.name === 'title') titleTouchedRef.current = true;
    });
    return () => subscription.unsubscribe();
  }, [form]);

  React.useEffect(() => {
    if (!overview) return;
    const chosen = overview.sections.filter((section) =>
      selected.includes(section.sectionKey),
    );
    if (chosen.length === 0) return;
    const titles = chosen.map((section) =>
      localizedSpaceContextSectionTitle(section, t),
    );
    if (!titleTouchedRef.current) {
      const generated = t('proposeForm.title', {
        sections: titles.join(', '),
      });
      form.setValue(
        'title',
        generated.length > 50 ? t('proposeForm.titleShort') : generated,
        { shouldDirty: false },
      );
    }
    // The editor emits `onChange('')` on mount, so a change event alone does not
    // mean the member wrote anything; only keep content that differs from ours.
    const currentDescription = form.getValues('description') ?? '';
    if (
      !currentDescription.trim() ||
      currentDescription === generatedDescriptionRef.current
    ) {
      const generated = buildProposalMarkdown(
        chosen.map((section) => ({
          key: section.sectionKey,
          title: section.title,
          markdown: section.markdown,
          change: section.pendingChange,
        })),
      ).slice(0, 4000);
      generatedDescriptionRef.current = generated;
      form.setValue('description', generated, { shouldDirty: false });
    }
  }, [form, overview, selected, t]);

  const linkSectionsToProposal = React.useCallback(
    async (documentId: number, sectionKeys?: SpaceContextSectionKey[]) => {
      const keys = sectionKeys ?? submittedSectionKeysRef.current ?? selected;
      if (linkedRef.current || keys.length === 0) return;
      setLinkError(false);
      try {
        await proposeSpaceContextSectionsRequest({
          spaceSlug,
          sectionKeys: keys,
          documentId,
          getAccessToken,
        });
        linkedRef.current = true;
      } catch {
        setLinkError(true);
      }
    },
    [getAccessToken, selected, spaceSlug],
  );

  React.useEffect(() => {
    const documentId = agreement?.id;
    const keys = submittedSectionKeysRef.current ?? selected;
    const uploadSucceeded = taskState.UPLOAD_FILES.status === 'isDone';
    if (
      typeof documentId !== 'number' ||
      !canLinkCompassSectionsToProposal({
        documentId,
        web3ProposalId: agreement?.web3ProposalId,
        uploadSucceeded,
        alreadyLinked: linkedRef.current,
        sectionCount: keys.length,
      })
    ) {
      return;
    }
    void linkSectionsToProposal(documentId, keys);
  }, [
    agreement?.id,
    agreement?.web3ProposalId,
    linkSectionsToProposal,
    selected,
    taskState.UPLOAD_FILES.status,
  ]);

  const selectionBlocked = selected.some((key) => {
    const section = overview?.sections.find((item) => item.sectionKey === key);
    return !section || !isProposableSection(section);
  });

  const handleCreate = async (data: FormValues) => {
    if (selected.length === 0 || selectionBlocked) return;
    submittedSectionKeysRef.current = [...selected];
    await createAgreement({
      ...data,
      label: SPACE_CONTEXT_DOCUMENT_LABEL,
      spaceId: spaceId as number,
      ...(typeof web3SpaceId === 'number' ? { web3SpaceId } : {}),
    });
  };

  const retryDocumentId = agreement?.id;

  const loadingMessage = isError ? (
    <div className="flex flex-col">
      <div>{tSpaces('errorOhSnap')}</div>
      <Button onClick={reset}>{tSpaces('reset')}</Button>
    </div>
  ) : (
    <div>{currentAction}</div>
  );

  return (
    <SpaceLoadingBackdrop
      progress={progress}
      isLoading={isPending}
      fullHeight
      showKeepWindowOpenMessage
      keepWindowOpenMessage={tAgreementFlow('loadingBackdrop.keepWindowOpen')}
      message={loadingMessage}
    >
      <Form {...form}>
        <form
          ref={formRef}
          onSubmit={form.handleSubmit(handleCreate)}
          className="flex flex-col gap-5"
        >
          <CreateAgreementBaseFields
            creator={{
              id: person?.id,
              avatar: person?.avatarUrl || '',
              name: person?.name || '',
              surname: person?.surname || '',
            }}
            successfulUrl={successfulUrl}
            closeUrl={closeUrl || successfulUrl}
            backUrl={backUrl}
            isLoading={false}
            label={SPACE_CONTEXT_DOCUMENT_LABEL}
            stickyHeaderTitle={t('proposeForm.header')}
            progress={progress}
            hideLeadImage
            contentLabel={
              <span className={FIELD_LABEL_CLASS}>
                {tAgreementFlow('createAgreementBaseFields.proposalContent')}{' '}
                <RequirementMark /> {'— '}
                {t('proposeForm.contentPrefilled')}
              </span>
            }
            beforeContent={
              <section className="space-y-3.5">
                <div className="space-y-3.5">
                  <p className={FIELD_LABEL_CLASS}>
                    {t('proposeForm.proposalType')}
                  </p>
                  <Badge variant="outline" colorVariant="neutral">
                    {t('proposeForm.proposalTypeValue')}
                  </Badge>
                </div>
                <fieldset className="space-y-3.5">
                  <legend className={cn(FIELD_LABEL_CLASS, 'mb-3.5')}>
                    {t('proposeForm.sections')} <RequirementMark />
                  </legend>
                  <div className="craft-card divide-y divide-border/70">
                    {(overview?.sections ?? []).map((section) => {
                      const disabled = !isProposableSection(section);
                      const selectionLocked = typeof agreement?.id === 'number';
                      const checked = selected.includes(section.sectionKey);
                      return (
                        <label
                          key={section.sectionKey}
                          className={cn(
                            'flex items-center gap-3 px-3.5 py-2.5',
                            disabled || selectionLocked
                              ? 'cursor-not-allowed'
                              : 'cursor-pointer',
                            disabled && 'opacity-45',
                          )}
                        >
                          <Checkbox
                            checked={checked}
                            disabled={disabled || selectionLocked}
                            onCheckedChange={(value) => {
                              setSelected((current) => {
                                if (value === true) {
                                  return current.includes(section.sectionKey)
                                    ? current
                                    : [...current, section.sectionKey];
                                }
                                return current.filter(
                                  (key) => key !== section.sectionKey,
                                );
                              });
                            }}
                          />
                          <span className="flex min-w-0 flex-1 items-baseline gap-3">
                            <span className="shrink-0 text-2 font-medium text-foreground">
                              {localizedSpaceContextSectionTitle(section, t)}
                            </span>
                            <span className="craft-meta min-w-0 truncate">
                              {sectionMeta(section, t)}
                            </span>
                          </span>
                          <SpaceContextStatusChip status={section.status} />
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              </section>
            }
          />

          {error ? (
            <div className="craft-card px-4 py-6">
              <p className="text-2 text-error-11">{t('error.load')}</p>
              <Button
                type="button"
                className="mt-3"
                variant="outline"
                colorVariant="neutral"
                onClick={() => void refresh()}
              >
                {t('error.retry')}
              </Button>
            </div>
          ) : null}

          {linkError && typeof retryDocumentId === 'number' ? (
            <div className="craft-card px-4 py-6">
              <p className="text-2 text-error-11">{t('error.link')}</p>
              <Button
                type="button"
                className="mt-3"
                variant="outline"
                colorVariant="neutral"
                onClick={() =>
                  void linkSectionsToProposal(
                    retryDocumentId,
                    submittedSectionKeysRef.current ?? selected,
                  )
                }
              >
                {t('error.retry')}
              </Button>
            </div>
          ) : null}

          <div className="flex flex-col gap-3 border-t border-border/70 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
            <p className="craft-meta">{t('proposeForm.onPassNote')}</p>
            <div className="flex shrink-0 justify-end gap-2">
              <Button asChild variant="outline" colorVariant="neutral">
                <Link href={closeUrl || successfulUrl} scroll={false}>
                  {t('proposeForm.cancel')}
                </Link>
              </Button>
              <Button
                type="submit"
                disabled={selected.length === 0 || selectionBlocked}
              >
                {tAgreementFlow('buttons.publish')}
              </Button>
            </div>
          </div>
        </form>
      </Form>
    </SpaceLoadingBackdrop>
  );
}
