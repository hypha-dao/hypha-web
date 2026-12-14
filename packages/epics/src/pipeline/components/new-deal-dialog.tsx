'use client';

import React from 'react';
import {
  currencyForCountry,
  DEAL_CONTACT_TYPES,
  DEAL_NOTE_MARKDOWN_MAX,
  DEAL_PRIORITIES,
  isGrantOrTenderSwimlane,
  packDealNote,
  resolveDefaultStageSlug,
  resolveDefaultTrackSlug,
  resolveRegionForSpace,
  useDealMutations,
  usePipelineConfig,
  usePipelineSettings,
  type DealNoteAttachment,
  type DealPriority,
  type PipelineStatus,
  type PipelineSwimlane,
  type Region,
} from '@hypha-platform/core/client';
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@hypha-platform/ui';
import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import {
  signalVideoLinkHost,
  signalVideoLinkProblem,
} from '../../coherence/utils/signal-video';
import type { UseMembers } from '../../spaces';
import { CountrySelect } from './country-select';
import {
  DealNoteComposer,
  PartialDealNoteUploadError,
  uploadDealNoteFiles,
  useDealNoteUpload,
} from './deal-note-composer';
import { SpaceMemberSelect } from './space-member-select';

function keepUploadedFiles(
  error: unknown,
  current: DealNoteAttachment[],
  pending: File[],
  setCurrent: (files: DealNoteAttachment[]) => void,
  setPending: (files: File[]) => void,
) {
  if (
    !(error instanceof PartialDealNoteUploadError) ||
    error.saved.length === 0
  ) {
    return;
  }
  setCurrent([...current, ...error.saved]);
  setPending(pending.slice(error.saved.length));
}

type NewDealDialogProps = {
  spaceSlug: string;
  useMembers: UseMembers;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultSwimlane?: PipelineSwimlane;
};

function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 text-1 text-neutral-11">
      <span>
        {label}
        {required ? <span className="text-red-11"> *</span> : null}
      </span>
      {children}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="pt-1 text-1 font-medium uppercase tracking-wide text-neutral-11">
      {children}
    </div>
  );
}

export function NewDealDialog({
  spaceSlug,
  useMembers,
  open,
  onOpenChange,
  defaultSwimlane,
}: NewDealDialogProps) {
  const t = useTranslations('Pipeline');
  const tMedia = useTranslations('CoherenceTab');
  const { createDeal, isCreating } = useDealMutations(spaceSlug);
  const { jwt, upload, isUploading } = useDealNoteUpload();
  const { countryFocus } = usePipelineSettings(spaceSlug);
  const {
    regions,
    defaultRegion,
    tracks,
    stages,
    itemSingular,
    itemPlural,
    isLoading: isConfigLoading,
  } = usePipelineConfig(spaceSlug);
  const itemLabels = { item: itemSingular, items: itemPlural };
  const resolvedDefaultSwimlane =
    defaultSwimlane && tracks.some((track) => track.slug === defaultSwimlane)
      ? defaultSwimlane
      : resolveDefaultTrackSlug(tracks);
  const defaultStatus = resolveDefaultStageSlug(stages);
  const { persons, isLoading: isLoadingMembers } = useMembers({
    spaceSlug,
    paginationDisabled: true,
  });

  const [title, setTitle] = React.useState('');
  const [accountManagerId, setAccountManagerId] = React.useState<string | null>(
    null,
  );
  const [teamMemberIds, setTeamMemberIds] = React.useState<string[]>([]);
  const [swimlane, setSwimlane] = React.useState<PipelineSwimlane | ''>(
    resolvedDefaultSwimlane,
  );
  const [status, setStatus] = React.useState<PipelineStatus>(defaultStatus);
  const swimlaneTouchedRef = React.useRef(false);
  const statusTouchedRef = React.useRef(false);
  const [region, setRegion] = React.useState<Region>(defaultRegion);
  const [country, setCountry] = React.useState<string | null>(null);
  const [value, setValue] = React.useState('');
  const [priority, setPriority] = React.useState<DealPriority>('medium');
  const [contactUrl, setContactUrl] = React.useState('');
  const [firstName, setFirstName] = React.useState('');
  const [lastName, setLastName] = React.useState('');
  const [role, setRole] = React.useState('');
  const [contactType, setContactType] = React.useState<string>(
    DEAL_CONTACT_TYPES[0],
  );
  const [dept, setDept] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [mobile, setMobile] = React.useState('');
  const [linkedin, setLinkedin] = React.useState('');
  const [notesMarkdown, setNotesMarkdown] = React.useState('');
  const [noteImages, setNoteImages] = React.useState<DealNoteAttachment[]>([]);
  const [noteImageFiles, setNoteImageFiles] = React.useState<File[]>([]);
  const [noteDocuments, setNoteDocuments] = React.useState<
    DealNoteAttachment[]
  >([]);
  const [noteDocumentFiles, setNoteDocumentFiles] = React.useState<File[]>([]);
  const [noteVideoUrl, setNoteVideoUrl] = React.useState('');
  const [showNoteVideo, setShowNoteVideo] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [showSuccess, setShowSuccess] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const successTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  // Bumped on open/close so a cancelled upload cannot mutate a new draft.
  const submitIdRef = React.useRef(0);
  // Portal member/country menus into the dialog so they stay clickable
  // without a nested modal pointer-events lock (that blocked Create card).
  const [dialogContentEl, setDialogContentEl] =
    React.useState<HTMLDivElement | null>(null);
  const isBusy = isSubmitting || isCreating || isUploading;

  React.useEffect(
    () => () => {
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    },
    [],
  );

  const members = persons?.data ?? [];

  const resetForm = React.useCallback(() => {
    setTitle('');
    setAccountManagerId(null);
    setTeamMemberIds([]);
    swimlaneTouchedRef.current = false;
    statusTouchedRef.current = false;
    setSwimlane(resolvedDefaultSwimlane);
    setStatus(defaultStatus);
    setRegion(defaultRegion);
    setCountry(null);
    setValue('');
    setPriority('medium');
    setContactUrl('');
    setFirstName('');
    setLastName('');
    setRole('');
    setContactType(DEAL_CONTACT_TYPES[0]);
    setDept('');
    setEmail('');
    setMobile('');
    setLinkedin('');
    setNotesMarkdown('');
    setNoteImages([]);
    setNoteImageFiles([]);
    setNoteDocuments([]);
    setNoteDocumentFiles([]);
    setNoteVideoUrl('');
    setShowNoteVideo(false);
    setError(null);
  }, [defaultRegion, defaultStatus, resolvedDefaultSwimlane]);

  // Reset only on the closed → open transition. `resetForm`'s identity can
  // change while the dialog is open (async pipeline config resolving); that
  // must not wipe in-progress input.
  const wasOpenRef = React.useRef(false);
  React.useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (open && !wasOpen) {
      submitIdRef.current += 1;
      setIsSubmitting(false);
      resetForm();
    }
    if (!open && wasOpen) {
      submitIdRef.current += 1;
      setIsSubmitting(false);
    }
  }, [open, resetForm]);

  const handleOpenChange = React.useCallback(
    (next: boolean) => {
      if (!next) {
        // Invalidate before the parent closes so an in-flight upload cannot
        // write into a reopened draft (Cancel must not wait on the effect).
        submitIdRef.current += 1;
        setIsSubmitting(false);
      }
      onOpenChange(next);
    },
    [onOpenChange],
  );

  React.useEffect(() => {
    if (isConfigLoading) return;
    if (
      !swimlaneTouchedRef.current ||
      !tracks.some((track) => track.slug === swimlane)
    ) {
      setSwimlane(resolvedDefaultSwimlane);
    }
    if (
      !statusTouchedRef.current ||
      !stages.some((stage) => stage.slug === status)
    ) {
      setStatus(defaultStatus);
    }
  }, [
    defaultStatus,
    isConfigLoading,
    resolvedDefaultSwimlane,
    stages,
    status,
    swimlane,
    tracks,
  ]);

  const canSubmit =
    Boolean(title.trim()) &&
    Boolean(swimlane) &&
    Boolean(region) &&
    Boolean(status) &&
    Boolean(firstName.trim()) &&
    !isConfigLoading;

  const submit = async () => {
    if (
      isConfigLoading ||
      !title.trim() ||
      !swimlane ||
      !region ||
      !status ||
      !firstName.trim()
    ) {
      setError(t('newDeal.validationRequired'));
      return;
    }

    const countryCode = country?.trim().toUpperCase() || null;
    const today = new Date();
    const nextActionDate = toDateOnly(today);
    const deadlineDate = new Date(today);
    deadlineDate.setMonth(deadlineDate.getMonth() + 1);

    const parsedAccountManagerId = accountManagerId
      ? Number(accountManagerId)
      : null;
    const parsedTeamMemberIds = teamMemberIds
      .map((id) => Number(id))
      .filter((id) => Number.isFinite(id) && id > 0);

    const contactPerson = [firstName.trim(), lastName.trim()]
      .filter(Boolean)
      .join(' ');

    if (notesMarkdown.trim().length > DEAL_NOTE_MARKDOWN_MAX) {
      setError(t('fields.notesTooLong', { max: DEAL_NOTE_MARKDOWN_MAX }));
      return;
    }
    const videoToStore = showNoteVideo ? noteVideoUrl.trim() : '';
    if (videoToStore) {
      const problem = signalVideoLinkProblem(videoToStore);
      if (problem === 'blocked') {
        setError(
          tMedia('signalFormVideoBlocked', {
            host: signalVideoLinkHost(videoToStore),
          }),
        );
        return;
      }
      if (problem === 'too-long') {
        setError(tMedia('signalFormVideoTooLong'));
        return;
      }
      if (problem === 'unsupported') {
        setError(tMedia('signalFormVideoUnsupported'));
        return;
      }
    }

    const submitId = ++submitIdRef.current;
    setIsSubmitting(true);
    setError(null);
    try {
      let nextImages = noteImages;
      let nextDocuments = noteDocuments;
      if ((noteImageFiles.length > 0 || noteDocumentFiles.length > 0) && !jwt) {
        throw new Error(t('newDeal.attachmentAuthRequired'));
      }
      if (noteImageFiles.length > 0) {
        try {
          const uploadedImages = await uploadDealNoteFiles(
            noteImageFiles,
            upload,
          );
          if (submitId !== submitIdRef.current) return;
          nextImages = [...noteImages, ...uploadedImages];
          setNoteImages(nextImages);
          setNoteImageFiles([]);
        } catch (uploadError) {
          if (submitId !== submitIdRef.current) return;
          keepUploadedFiles(
            uploadError,
            noteImages,
            noteImageFiles,
            setNoteImages,
            setNoteImageFiles,
          );
          throw uploadError;
        }
      }
      if (noteDocumentFiles.length > 0) {
        try {
          const uploadedDocuments = await uploadDealNoteFiles(
            noteDocumentFiles,
            upload,
          );
          if (submitId !== submitIdRef.current) return;
          nextDocuments = [...noteDocuments, ...uploadedDocuments];
          setNoteDocuments(nextDocuments);
          setNoteDocumentFiles([]);
        } catch (uploadError) {
          if (submitId !== submitIdRef.current) return;
          keepUploadedFiles(
            uploadError,
            noteDocuments,
            noteDocumentFiles,
            setNoteDocuments,
            setNoteDocumentFiles,
          );
          throw uploadError;
        }
      }

      const notes = packDealNote(notesMarkdown, {
        images: nextImages,
        documents: nextDocuments,
        videoUrl: videoToStore || null,
      });

      if (submitId !== submitIdRef.current) return;
      await createDeal({
        title: title.trim(),
        pipelineSwimlane: swimlane,
        pipelineStatus: status,
        region,
        country: countryCode,
        value: value ? Number(value) : 0,
        currency: currencyForCountry(countryCode),
        priority,
        status: 'active',
        nextActionDate,
        submissionDeadline: isGrantOrTenderSwimlane(swimlane)
          ? toDateOnly(deadlineDate)
          : null,
        accountManagerId: parsedAccountManagerId,
        teamMemberIds: parsedTeamMemberIds,
        contactUrl: contactUrl.trim() || null,
        contactPerson: contactPerson || null,
        contactEmail: email.trim() || null,
        linkedinUrl: linkedin.trim() || null,
        notes,
        contacts: [
          {
            firstName: firstName.trim(),
            lastName: lastName.trim() || undefined,
            role: role.trim() || undefined,
            contactType: contactType || undefined,
            dept: dept.trim() || undefined,
            email: email.trim() || undefined,
            mobile: mobile.trim() || undefined,
            linkedin: linkedin.trim() || undefined,
            isPrimary: true,
          },
        ],
      });
      if (submitId !== submitIdRef.current) return;
      resetForm();
      onOpenChange(false);
      // Brief success notice instead of opening the deal details panel.
      setShowSuccess(true);
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
      successTimerRef.current = setTimeout(() => setShowSuccess(false), 3500);
    } catch (err) {
      if (submitId !== submitIdRef.current) return;
      setError(err instanceof Error ? err.message : t('newDeal.createFailed'));
    } finally {
      if (submitId === submitIdRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        ref={setDialogContentEl}
        className="flex max-h-[85vh] flex-col overflow-hidden"
        onPointerDownOutside={(event) => {
          if (isBusy) {
            event.preventDefault();
            return;
          }
          const target = event.target as HTMLElement | null;
          if (target?.closest('[data-pipeline-select-content="true"]')) {
            event.preventDefault();
          }
        }}
        onInteractOutside={(event) => {
          if (isBusy) {
            event.preventDefault();
            return;
          }
          const target = event.target as HTMLElement | null;
          if (target?.closest('[data-pipeline-select-content="true"]')) {
            event.preventDefault();
          }
        }}
        onFocusOutside={(event) => {
          const target = event.target as HTMLElement | null;
          if (target?.closest('[data-pipeline-select-content="true"]')) {
            event.preventDefault();
          }
        }}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>{t('newDeal.title', itemLabels)}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <SectionTitle>{t('newDeal.overviewSection')}</SectionTitle>

          <Field label={t('newDeal.titleLabel')} required>
            <Input
              placeholder={t('newDeal.titlePlaceholder', itemLabels)}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>

          <Field label={t('newDeal.accountManagerLabel')}>
            <SpaceMemberSelect
              members={members}
              value={accountManagerId}
              onChange={setAccountManagerId}
              allowUnassigned
              popoverModal={false}
              portalContainer={dialogContentEl}
              unassignedLabel={t('newDeal.accountManagerUnassigned')}
              placeholder={
                isLoadingMembers
                  ? t('newDeal.loadingMembers')
                  : t('newDeal.accountManagerUnassigned')
              }
              searchPlaceholder={t('newDeal.memberSearch')}
              emptyListMessage={t('newDeal.noMembers')}
              unknownLabel={t('newDeal.unknownMember')}
              disabled={isLoadingMembers}
            />
          </Field>

          <Field label={t('newDeal.teammatesLabel')}>
            <SpaceMemberSelect
              mode="multi"
              members={members}
              value={teamMemberIds}
              onChange={setTeamMemberIds}
              popoverModal={false}
              portalContainer={dialogContentEl}
              placeholder={
                isLoadingMembers
                  ? t('newDeal.loadingMembers')
                  : t('newDeal.teammatesPlaceholder')
              }
              searchPlaceholder={t('newDeal.memberSearch')}
              emptyListMessage={t('newDeal.noMembers')}
              unknownLabel={t('newDeal.unknownMember')}
              disabled={isLoadingMembers}
            />
          </Field>

          <Field label={t('newDeal.swimlaneLabel')} required>
            <Select
              value={swimlane || undefined}
              onValueChange={(v) => {
                swimlaneTouchedRef.current = true;
                setSwimlane(v as PipelineSwimlane);
                setStatus(defaultStatus);
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder={t('newDeal.swimlanePlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {tracks.map((track) => (
                  <SelectItem key={track.slug} value={track.slug}>
                    {track.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field label={t('newDeal.countryLabel')}>
            <CountrySelect
              value={country}
              countryFocus={countryFocus}
              popoverModal={false}
              portalContainer={dialogContentEl}
              placeholder={t('newDeal.countryPlaceholder')}
              searchPlaceholder={t('newDeal.countrySearch')}
              noneLabel={t('fields.noCountry')}
              emptyListMessage={t('newDeal.noCountries')}
              onChange={(code) => {
                setCountry(code);
                if (code) {
                  setRegion(
                    resolveRegionForSpace(code, regions, defaultRegion),
                  );
                }
              }}
            />
          </Field>

          <Field label={t('newDeal.regionLabel')} required>
            <Select
              value={region}
              onValueChange={(v) => setRegion(v as Region)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {regions.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field label={t('newDeal.executionStatusLabel')} required>
            <Select
              value={status}
              disabled={!swimlane}
              onValueChange={(v) => {
                statusTouchedRef.current = true;
                setStatus(v as PipelineStatus);
              }}
            >
              <SelectTrigger>
                <SelectValue
                  placeholder={t('newDeal.executionStatusPlaceholder')}
                />
              </SelectTrigger>
              <SelectContent>
                {stages.map((stage) => (
                  <SelectItem key={stage.slug} value={stage.slug}>
                    {stage.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label={t('newDeal.valueLabel')}>
              <Input
                type="number"
                min={0}
                placeholder={t('newDeal.valuePlaceholder')}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </Field>
            <Field label={t('newDeal.priorityLabel')}>
              <Select
                value={priority}
                onValueChange={(v) => setPriority(v as DealPriority)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DEAL_PRIORITIES.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <SectionTitle>{t('fields.notes')}</SectionTitle>
          <DealNoteComposer
            markdown={notesMarkdown}
            images={noteImages}
            imageFiles={noteImageFiles}
            documents={noteDocuments}
            documentFiles={noteDocumentFiles}
            videoUrl={noteVideoUrl}
            showVideo={showNoteVideo}
            disabled={isBusy}
            onMarkdownChange={setNotesMarkdown}
            onImagesChange={setNoteImages}
            onImageFilesChange={setNoteImageFiles}
            onDocumentsChange={setNoteDocuments}
            onDocumentFilesChange={setNoteDocumentFiles}
            onVideoUrlChange={setNoteVideoUrl}
            onShowVideoChange={setShowNoteVideo}
          />

          <SectionTitle>{t('newDeal.contactSection')}</SectionTitle>

          <Field label={t('newDeal.companyUrlLabel')}>
            <Input
              placeholder={t('newDeal.companyUrlPlaceholder')}
              value={contactUrl}
              onChange={(e) => setContactUrl(e.target.value)}
            />
          </Field>

          <div className="flex flex-col gap-3 rounded-lg border border-neutral-5 bg-neutral-2 p-3">
            <div className="flex items-center gap-2">
              <span className="text-2 font-medium text-neutral-12">
                {t('newDeal.contact1')}
              </span>
              <span className="rounded bg-accent-4 px-1.5 py-0.5 text-1 text-accent-11">
                {t('contacts.primary')}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label={t('contacts.firstName')} required>
                <Input
                  placeholder={t('newDeal.firstNamePlaceholder')}
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                />
              </Field>
              <Field label={t('contacts.lastName')}>
                <Input
                  placeholder={t('newDeal.lastNamePlaceholder')}
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                />
              </Field>
            </div>

            <Field label={t('contacts.role')}>
              <Input
                placeholder={t('newDeal.rolePlaceholder')}
                value={role}
                onChange={(e) => setRole(e.target.value)}
              />
            </Field>

            <Field label={t('newDeal.contactTypeLabel')}>
              <Select value={contactType} onValueChange={setContactType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DEAL_CONTACT_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label={t('newDeal.departmentLabel')}>
              <Input
                placeholder={t('newDeal.departmentPlaceholder')}
                value={dept}
                onChange={(e) => setDept(e.target.value)}
              />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label={t('contacts.email')}>
                <Input
                  type="email"
                  placeholder={t('newDeal.emailPlaceholder')}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
              <Field label={t('newDeal.mobileLabel')}>
                <Input
                  placeholder={t('newDeal.mobilePlaceholder')}
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                />
              </Field>
            </div>

            <Field label={t('newDeal.linkedinLabel')}>
              <Input
                placeholder={t('newDeal.linkedinPlaceholder')}
                value={linkedin}
                onChange={(e) => setLinkedin(e.target.value)}
              />
            </Field>
          </div>

          {error ? (
            <p className="text-1 text-red-11" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 justify-end gap-2 border-t border-border pt-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
          >
            {t('cancel')}
          </Button>
          <Button
            type="button"
            disabled={!canSubmit || isBusy || isConfigLoading}
            onClick={submit}
          >
            {isBusy ? t('saving') : t('newDeal.create')}
          </Button>
        </div>
      </DialogContent>

      {showSuccess ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[300] flex items-center gap-2 rounded-md border border-neutral-6 bg-neutral-1 px-4 py-2.5 text-2 text-neutral-12 shadow-lg"
        >
          <Check className="size-4 text-accent-11" />
          {t('newDeal.created', itemLabels)}
        </div>
      ) : null}
    </Dialog>
  );
}
