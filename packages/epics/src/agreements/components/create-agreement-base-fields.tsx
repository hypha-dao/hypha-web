'use client';

import { useFormContext } from 'react-hook-form';
import {
  Button,
  Input,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormMessage,
  UploadLeadImage,
  Separator,
  Badge,
  AddAttachment,
  RichTextEditor,
  FormLabel,
  RequirementMark,
  Image,
} from '@hypha-platform/ui';
import { Text } from '@radix-ui/themes';
import { PersonAvatar } from '../../people/components/person-avatar';
import { z } from 'zod';
import {
  ALLOWED_IMAGE_FILE_SIZE,
  createAgreementFiles,
  schemaCreateAgreement,
  UPLOADTHING_STANDARD_MAX_FILE_COUNT,
  useSpaceBySlug,
  useSpaceMinProposalDuration,
  useSpaceDetailsWeb3Rpc,
  useIsDelegate,
  useJwt,
  useMe,
  PostNotifyProposalCreatedInput,
} from '@hypha-platform/core/client';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { getDurationParts } from '@hypha-platform/ui-utils';

import { useTheme } from 'next-themes';
import { Locale } from '@hypha-platform/i18n';
import { ButtonBack, ButtonClose } from '../../common';
import { useProposalNotifications } from '../../governance/hooks';
import React from 'react';
import { useTranslations } from 'next-intl';
import { RotateCcw, Video } from 'lucide-react';
import { cn } from '@hypha-platform/ui-utils';
import { SignalImagePicker } from '../../coherence/components/signal-image-picker';
import {
  signalVideoLinkHost,
  signalVideoLinkProblem,
} from '../../coherence/utils/signal-video';
import {
  PROPOSAL_DOCUMENT_ACCEPT,
  PROPOSAL_IMAGE_ACCEPT,
  agreementMediaItem,
  splitAgreementAttachments,
  type AgreementMediaItem,
} from './agreement-media';
import {
  RESUBMIT_FORM_DATA_KEY,
  RESUBMIT_PROPOSAL_DATA_KEY,
  getProposalTemplateSegmentFromPathname,
  isLegacyGenericResubmitSegment,
} from '../../utils/resubmit-proposal-template';
import { revalidateSpaceMemoryOrg } from '../../coherence/hooks/use-space-memory-org';

/** Session payload for `RESUBMIT_FORM_DATA_KEY` (lead image / attachments bridge). */
export type ResubmitFormData = {
  resubmitTemplateSegment?: string;
  leadImage?: string;
  videoUrl?: string;
  attachments?: (string | { name: string; url: string })[];
  applied?: boolean;
};

type Creator = {
  id?: number;
  avatar: string;
  name: string;
  surname: string;
};

const schemaCreateAgreementForm =
  schemaCreateAgreement.extend(createAgreementFiles);

export type CreateAgreementFormData = z.infer<typeof schemaCreateAgreementForm>;

type AttachmentListItem = NonNullable<
  CreateAgreementFormData['attachments']
>[number];

export type CreateAgreementFormProps = {
  creator?: Creator;
  isLoading?: boolean;
  successfulUrl: string;
  closeUrl: string;
  backUrl?: string;
  backLabel?: string;
  label?: string;
  /** When set, shown in sticky header instead of `label` (web3 submission still uses `label`). */
  stickyHeaderTitle?: string;
  mode?: 'agreement' | 'memory';
  progress: number;
  /** Proposal types without a banner skip the lead image (and the space-banner default). */
  hideLeadImage?: boolean;
  /** Type-specific fields rendered between the header and the content editor. */
  beforeContent?: React.ReactNode;
  /** Replaces the whole content label, including its requirement mark. */
  contentLabel?: React.ReactNode;
};

type Callback = () => Promise<void>;
type CallbackList = Array<Callback>;

export function CreateAgreementBaseFields({
  creator,
  isLoading = false,
  successfulUrl,
  closeUrl,
  backUrl,
  backLabel,
  label,
  stickyHeaderTitle,
  mode = 'agreement',
  progress,
  hideLeadImage = false,
  beforeContent,
  contentLabel: contentLabelOverride,
}: CreateAgreementFormProps) {
  const tAgreementFlow = useTranslations('AgreementFlow');
  const tCoherence = useTranslations('CoherenceTab');
  const tMedia = useTranslations('CoherenceTab');
  const tCommon = useTranslations('Common');
  const translateEditor = React.useCallback(
    (
      key: string,
      defaultValue: string | undefined,
      interpolations?: Record<string, string | number>,
    ) => {
      const translationKey = `createAgreementBaseFields.editor.${key}`;

      if (!tAgreementFlow.has(translationKey)) {
        return defaultValue ?? key;
      }

      return tAgreementFlow(translationKey, interpolations);
    },
    [tAgreementFlow],
  );
  const { lang, id: spaceSlug } = useParams<{ lang: Locale; id: string }>();
  const pathname = usePathname();
  const { jwt: authToken } = useJwt();
  const router = useRouter();

  const form = useFormContext<CreateAgreementFormData>();
  const resolvedBackLabel =
    backLabel ?? tAgreementFlow('createAgreementBaseFields.backToCreate');
  const resolvedLabel =
    label ?? tAgreementFlow('createAgreementBaseFields.agreementLabel');
  const titlePlaceholder =
    mode === 'memory'
      ? tCoherence.has('newMemoryTitlePlaceholder')
        ? tCoherence('newMemoryTitlePlaceholder')
        : tCoherence('newMemory')
      : tAgreementFlow('createAgreementBaseFields.proposalTitlePlaceholder');
  const contentLabel =
    mode === 'memory'
      ? tCoherence.has('newMemoryContentLabel')
        ? tCoherence('newMemoryContentLabel')
        : tCoherence('description')
      : tAgreementFlow('createAgreementBaseFields.proposalContent');
  const contentPlaceholder =
    mode === 'memory'
      ? tCoherence.has('newMemoryContentPlaceholder')
        ? tCoherence('newMemoryContentPlaceholder')
        : tCoherence('descriptionPlaceholder')
      : tAgreementFlow('createAgreementBaseFields.proposalContentPlaceholder');
  const attachmentLabel =
    mode === 'memory'
      ? tCoherence.has('newMemoryAddDocumentLabel')
        ? tCoherence('newMemoryAddDocumentLabel')
        : tAgreementFlow('createAgreementBaseFields.addAttachmentLabel')
      : tAgreementFlow('createAgreementBaseFields.addAttachmentLabel');

  if (!form) {
    return (
      <div>
        {tAgreementFlow('createAgreementBaseFields.formContextMissing')}
      </div>
    );
  }

  const [resubmitFormData, setResubmitFormData] = React.useState<{
    leadImage?: string;
    attachments?: (string | { name: string; url: string })[];
  } | null>(null);
  const [existingAttachments, setExistingAttachments] = React.useState<
    (string | { name: string; url: string })[]
  >([]);
  const [imageFiles, setImageFiles] = React.useState<File[]>([]);
  const [documentFiles, setDocumentFiles] = React.useState<File[]>([]);
  const [keptImages, setKeptImages] = React.useState<AgreementMediaItem[]>([]);
  const [keptDocuments, setKeptDocuments] = React.useState<
    AgreementMediaItem[]
  >([]);
  const [showVideo, setShowVideo] = React.useState(false);
  const watchedVideoUrl = form.watch('videoUrl');

  const writeProposalAttachments = React.useCallback(
    (
      images: AgreementMediaItem[],
      nextImageFiles: File[],
      documents: AgreementMediaItem[],
      nextDocumentFiles: File[],
    ) => {
      form.setValue(
        'attachments',
        [...images, ...documents, ...nextImageFiles, ...nextDocumentFiles],
        { shouldDirty: true, shouldValidate: false },
      );
    },
    [form],
  );

  React.useEffect(() => {
    if (typeof window === 'undefined') return;

    try {
      const data = sessionStorage.getItem(RESUBMIT_FORM_DATA_KEY);
      if (!data) return;

      const parsed = JSON.parse(data) as ResubmitFormData;

      if (parsed.applied) {
        sessionStorage.removeItem(RESUBMIT_FORM_DATA_KEY);
        return;
      }

      const currentSegment =
        getProposalTemplateSegmentFromPathname(pathname) ?? '';
      const storedSegment = parsed.resubmitTemplateSegment;
      if (storedSegment === undefined) {
        if (!isLegacyGenericResubmitSegment(currentSegment)) {
          return;
        }
      } else if (storedSegment !== currentSegment) {
        return;
      }

      setResubmitFormData(parsed);
      if (parsed.attachments && parsed.attachments.length > 0) {
        setExistingAttachments(parsed.attachments);
        if (mode !== 'memory') {
          const split = splitAgreementAttachments(parsed.attachments);
          setKeptImages(split.images);
          setKeptDocuments(split.documents);
          writeProposalAttachments(split.images, [], split.documents, []);
        }
      }
      if (
        mode !== 'memory' &&
        typeof parsed.videoUrl === 'string' &&
        parsed.videoUrl.trim()
      ) {
        form.setValue('videoUrl', parsed.videoUrl, { shouldDirty: false });
        setShowVideo(true);
      }

      sessionStorage.setItem(
        RESUBMIT_FORM_DATA_KEY,
        JSON.stringify({
          ...parsed,
          resubmitTemplateSegment: storedSegment ?? currentSegment,
          applied: true,
        }),
      );
    } catch (error) {
      console.error('Error reading resubmit form data:', error);
      sessionStorage.removeItem(RESUBMIT_FORM_DATA_KEY);
    }
  }, [form, mode, pathname, writeProposalAttachments]);

  const videoWarning = !showVideo
    ? null
    : signalVideoLinkProblem(watchedVideoUrl) === 'blocked'
    ? tMedia('signalFormVideoBlocked', {
        host: signalVideoLinkHost(watchedVideoUrl),
      })
    : signalVideoLinkProblem(watchedVideoUrl) === 'too-long'
    ? tMedia('signalFormVideoTooLong')
    : signalVideoLinkProblem(watchedVideoUrl) === 'unsupported'
    ? tMedia('signalFormVideoUnsupported')
    : null;

  React.useEffect(() => {
    if (mode === 'memory') return;
    const current = form.getFieldState('videoUrl').error;
    if (!videoWarning) {
      if (current?.type === 'manual') form.clearErrors('videoUrl');
      return;
    }
    if (current?.message !== videoWarning) {
      form.setError('videoUrl', { type: 'manual', message: videoWarning });
    }
  }, [form, mode, videoWarning]);

  const { space } = useSpaceBySlug(spaceSlug as string);

  /** Pre-fill proposal banner from space hero image once (users can still replace it). */
  const hasAppliedSpaceBannerDefaultRef = React.useRef(false);

  React.useEffect(() => {
    if (hideLeadImage || resubmitFormData?.leadImage?.trim()) {
      return;
    }

    if (typeof window !== 'undefined') {
      try {
        const raw = sessionStorage.getItem(RESUBMIT_FORM_DATA_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { leadImage?: string };
          if (parsed?.leadImage?.trim()) {
            return;
          }
        }
      } catch {
        /* ignore */
      }
    }

    const bannerUrl = space?.leadImage?.trim();
    if (!bannerUrl || hasAppliedSpaceBannerDefaultRef.current) {
      return;
    }

    const current = form.getValues('leadImage');
    if (typeof current === 'string' && current.trim().length > 0) {
      return;
    }
    if (current instanceof File) {
      return;
    }

    form.setValue('leadImage', bannerUrl, { shouldValidate: true });
    hasAppliedSpaceBannerDefaultRef.current = true;
  }, [hideLeadImage, space?.leadImage, resubmitFormData, form]);

  const spaceIdBigInt =
    typeof space?.web3SpaceId === 'number'
      ? BigInt(space.web3SpaceId)
      : undefined;

  const { spaceDetails } = useSpaceDetailsWeb3Rpc({
    spaceId: space?.web3SpaceId as number,
  });

  const { duration } = useSpaceMinProposalDuration({
    spaceId: spaceIdBigInt ?? 0n,
    enabled: !!spaceIdBigInt,
  });

  const durationNumber =
    duration !== undefined && duration !== null ? Number(duration) : NaN;
  const hasVotingDuration = Number.isFinite(durationNumber);

  const formatVotingDuration = (seconds: number) => {
    const { unit, count } = getDurationParts(seconds);
    return tCommon(unit === 'hours' ? 'durationHours' : 'durationDays', {
      count,
    });
  };

  const quorumPct =
    spaceDetails?.quorum != null ? Number(spaceDetails.quorum) : NaN;
  const unityPct =
    spaceDetails?.unity != null ? Number(spaceDetails.unity) : NaN;
  const votingThresholdSummary =
    Number.isFinite(quorumPct) && Number.isFinite(unityPct)
      ? tAgreementFlow('createAgreementBaseFields.quorumUnityLine', {
          quorumPercent: quorumPct,
          unityPercent: unityPct,
          quorumLabel: tAgreementFlow('createAgreementBaseFields.quorumLabel'),
          unityLabel: tAgreementFlow('createAgreementBaseFields.unityLabel'),
        })
      : null;

  const { theme } = useTheme();

  const { isDelegate } = useIsDelegate({
    spaceId: space?.web3SpaceId as number,
  });

  const { person: me, isLoading: isLoadingMe } = useMe();

  const [delayedCallbacks, setDelayedCallbacks] = React.useState<CallbackList>(
    [],
  );

  React.useEffect(() => {
    if (progress < 100) {
      return;
    }
    if (delayedCallbacks.length === 0) {
      return;
    }
    (async (callbacks) => {
      for (const callback of callbacks) {
        try {
          await callback?.();
        } catch (error) {
          console.warn(error);
        }
      }
    })([...delayedCallbacks]);
    setDelayedCallbacks([]);
  }, [progress, delayedCallbacks, setDelayedCallbacks]);

  const progressRef = React.useRef(progress);
  progressRef.current = progress;

  const hasNavigatedAfterMemoryPublishRef = React.useRef(false);

  React.useEffect(() => {
    if (mode !== 'memory') return;
    if (progress < 100 || hasNavigatedAfterMemoryPublishRef.current) return;
    hasNavigatedAfterMemoryPublishRef.current = true;
    void revalidateSpaceMemoryOrg(spaceSlug).finally(() => {
      router.replace(successfulUrl, { scroll: false });
    });
  }, [mode, progress, router, spaceSlug, successfulUrl]);

  const postProposalCreated = React.useCallback(
    async ({ spaceId, creator }: PostNotifyProposalCreatedInput) => {
      if (isLoadingMe || !me?.address || !space?.web3SpaceId) {
        return;
      }
      if (
        creator !== (me.address as `0x${string}`) ||
        spaceId !== BigInt(space.web3SpaceId)
      ) {
        return;
      }
      if (successfulUrl) {
        if (progressRef.current < 100) {
          setDelayedCallbacks((prev) => {
            if (prev.length > 0) {
              // Normally should be called at most once
              return prev;
            }
            return [...prev, async () => router.push(successfulUrl)];
          });
        } else {
          router.push(successfulUrl);
        }
      }
    },
    [router, successfulUrl, me, isLoadingMe, space],
  );

  useProposalNotifications({
    lang,
    spaceSlug,
    authToken,
    postProposalCreated: mode === 'memory' ? undefined : postProposalCreated,
  });

  const handleResetForm = React.useCallback(() => {
    form.reset();
    setExistingAttachments([]);
    setResubmitFormData(null);
    try {
      sessionStorage.removeItem(RESUBMIT_FORM_DATA_KEY);
      sessionStorage.removeItem(RESUBMIT_PROPOSAL_DATA_KEY);
    } catch {
      /* ignore */
    }
    hasAppliedSpaceBannerDefaultRef.current = false;
  }, [form]);

  return (
    <>
      {/* Sticky header: compact toolbar row (fixed height) like legacy layout, then avatar + badges + title */}
      <div className="sticky top-0 z-[5] -mx-4 mb-4 border-b border-border/90 bg-background-2 lg:-mx-7">
        <div className="flex min-h-11 shrink-0 items-center gap-2 border-b border-border/80 px-4 lg:px-7">
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold leading-tight tracking-tight text-foreground">
            {stickyHeaderTitle ?? resolvedLabel}
          </h2>
          <div className="flex min-w-0 shrink items-center justify-start gap-1 overflow-x-auto overscroll-x-contain touch-pan-x md:justify-end">
            {backUrl && (
              <ButtonBack
                label={resolvedBackLabel}
                backUrl={backUrl}
                className="shrink-0 px-0 md:px-3 align-top"
              />
            )}
            {form.formState.isDirty ? (
              <Button
                type="button"
                variant="ghost"
                colorVariant="neutral"
                className="inline-flex shrink-0 items-center gap-1 px-0 text-neutral-10 md:px-3"
                onClick={handleResetForm}
              >
                <RotateCcw className="size-4 shrink-0" aria-hidden />
                {tAgreementFlow('createAgreementBaseFields.resetForm')}
              </Button>
            ) : null}
            <ButtonClose
              closeUrl={closeUrl}
              preferBack={mode === 'memory'}
              className="shrink-0 px-0 md:px-3 align-top"
            />
          </div>
        </div>
        <div className="px-4 pb-3 pt-3 lg:px-7">
          <div className="flex flex-col-reverse md:flex-row justify-between gap-4 md:gap-2">
            <div className="flex flex-grow gap-3">
              <PersonAvatar
                size="lg"
                isLoading={isLoading}
                avatarSrc={creator?.avatar}
                userName={`${creator?.name} ${creator?.surname}`}
                personId={creator?.id}
              />
              <div className="flex w-full min-w-0">
                <div className="flex flex-col w-full justify-between gap-4">
                  <div className="flex flex-row flex-wrap items-center gap-x-2 gap-y-2">
                    {isDelegate && (
                      <Badge
                        variant="outline"
                        colorVariant="accent"
                        isLoading={isLoading}
                      >
                        {tAgreementFlow('createAgreementBaseFields.delegate')}
                      </Badge>
                    )}
                  </div>
                  <div className="flex justify-between w-full gap-4">
                    <div className="flex flex-col gap-1.5 w-full sm:gap-2">
                      <FormField
                        control={form.control}
                        name="title"
                        render={({ field }) => (
                          <FormItem>
                            <FormControl>
                              <Input
                                rootClassName="!h-auto min-h-10 w-full sm:min-h-11"
                                placeholder={titlePlaceholder}
                                className="!h-auto min-h-10 w-full rounded-none border border-border bg-inherit py-1 text-lg font-semibold leading-snug tracking-tight text-foreground placeholder:!text-base placeholder:font-medium placeholder:leading-snug placeholder:text-muted-foreground/80 focus-visible:border-foreground sm:min-h-11 sm:text-xl sm:placeholder:!text-lg"
                                disabled={isLoading}
                                rightIcon={
                                  <RequirementMark className="h-4 w-4 !text-error-11 sm:h-4 sm:w-4" />
                                }
                                {...field}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <Text className="text-1 text-neutral-11">
                        {creator?.name} {creator?.surname}
                      </Text>
                    </div>
                    {mode !== 'memory' &&
                    hasVotingDuration &&
                    durationNumber === 0 ? (
                      <div className="flex gap-2 h-fit items-center pr-3">
                        <Image
                          className="max-w-[32px] max-h-[32px] min-w-[32px] min-h-[32px]"
                          width={32}
                          height={32}
                          src={
                            theme === 'light'
                              ? '/placeholder/auto-execution-icon-light.svg'
                              : '/placeholder/auto-execution-icon.svg'
                          }
                          alt={tAgreementFlow(
                            'createAgreementBaseFields.proposalMinimumVotingIconAlt',
                          )}
                        />
                        <div className="flex flex-col">
                          <span className="text-3 text-accent-11 text-nowrap font-medium">
                            {tAgreementFlow(
                              'createAgreementBaseFields.autoExecution',
                            )}
                          </span>
                          {votingThresholdSummary ? (
                            <span className="text-[10px] font-medium tracking-wider text-muted-foreground text-nowrap tabular-nums">
                              {votingThresholdSummary}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ) : mode !== 'memory' && hasVotingDuration ? (
                      <div className="flex gap-2 h-fit items-center pr-3">
                        <Image
                          className="max-w-[32px] max-h-[32px] min-w-[32px] min-h-[32px]"
                          width={32}
                          height={32}
                          src={
                            theme === 'light'
                              ? '/placeholder/non-auto-execution-icon-light.svg'
                              : '/placeholder/non-auto-execution-icon.svg'
                          }
                          alt={tAgreementFlow(
                            'createAgreementBaseFields.proposalMinimumVotingIconAlt',
                          )}
                        />
                        <div className="flex flex-col">
                          <span className="text-2 text-accent-11 text-nowrap font-medium">
                            {tAgreementFlow(
                              'createAgreementBaseFields.toVote',
                              {
                                duration: formatVotingDuration(durationNumber),
                              },
                            )}
                          </span>
                          {votingThresholdSummary ? (
                            <span className="text-[10px] font-medium tracking-wider text-muted-foreground text-nowrap tabular-nums">
                              {votingThresholdSummary}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <Separator />
      </div>
      <div className="flex flex-col gap-6">
        {beforeContent}
        {mode !== 'memory' && !hideLeadImage ? (
          <section className="rounded-none border border-border/70 bg-background-2 p-4 lg:p-6">
            <FormField
              control={form.control}
              name="leadImage"
              render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <UploadLeadImage
                      onChange={field.onChange}
                      maxFileSize={ALLOWED_IMAGE_FILE_SIZE}
                      enableImageResizer={true}
                      cropDialogLabels={{
                        title: tCommon('uploadLeadImage.cropTitle'),
                        description: tCommon('uploadLeadImage.cropDescription'),
                        cancel: tCommon('uploadLeadImage.cancel'),
                        confirm: tCommon('uploadLeadImage.confirm'),
                      }}
                      messages={{
                        dropHere: tCommon('uploadLeadImage.dropHere'),
                        fileTooLarge: tCommon('uploadLeadImage.fileTooLarge'),
                        uploadFailed: tCommon('uploadLeadImage.uploadFailed'),
                      }}
                      uploadText={tAgreementFlow.rich(
                        'createAgreementBaseFields.uploadImageLabel',
                        {
                          accent: (chunks) => (
                            <span className="text-accent-11">{chunks}</span>
                          ),
                        },
                      )}
                      defaultImage={
                        typeof field.value === 'string'
                          ? field.value.trim().length > 0
                            ? field.value
                            : null
                          : resubmitFormData?.leadImage?.trim()
                          ? resubmitFormData.leadImage
                          : undefined
                      }
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </section>
        ) : null}
        <section className="min-w-0 max-w-full overflow-hidden rounded-none border border-border/70 bg-background-2 p-4 lg:p-6">
          {mode === 'memory' ? (
            <FormField
              control={form.control}
              name="attachments"
              render={({ field }) => {
                const fieldValue = field.value || [];
                const newFiles = Array.isArray(fieldValue)
                  ? fieldValue.filter((item) => item instanceof File)
                  : [];
                const mergedAttachments: AttachmentListItem[] = [
                  ...existingAttachments,
                  ...newFiles,
                ];

                return (
                  <FormItem className="mb-6 min-w-0 max-w-full">
                    <FormLabel className="mb-2 block gap-1 text-sm font-medium text-foreground">
                      {tCoherence('newMemoryUploadDocumentsTitle')}{' '}
                      <RequirementMark />
                    </FormLabel>
                    <FormControl>
                      <AddAttachment
                        label={attachmentLabel}
                        onChange={(files) => {
                          field.onChange(files);
                          form.setValue(
                            'attachments',
                            [...existingAttachments, ...files],
                            { shouldValidate: true, shouldDirty: true },
                          );
                        }}
                        onExistingAttachmentsChange={(updated) => {
                          setExistingAttachments(updated);
                          form.setValue(
                            'attachments',
                            [...updated, ...newFiles],
                            { shouldValidate: true, shouldDirty: true },
                          );
                        }}
                        value={
                          mergedAttachments.length > 0
                            ? mergedAttachments
                            : undefined
                        }
                        defaultAttachments={
                          existingAttachments.length > 0
                            ? existingAttachments
                            : undefined
                        }
                      />
                    </FormControl>
                    <FormDescription />
                    <FormMessage />
                  </FormItem>
                );
              }}
            />
          ) : null}
          <FormField
            control={form.control}
            name="description"
            render={({ field }) => {
              const descriptionValue = field.value || '';

              return (
                <FormItem>
                  <FormLabel className="gap-1 text-foreground">
                    {contentLabelOverride ?? (
                      <>
                        {contentLabel} <RequirementMark />
                      </>
                    )}
                  </FormLabel>
                  <FormControl>
                    <div className="overflow-hidden rounded-none border border-border bg-background-2 shadow-none focus-within:border-foreground">
                      <RichTextEditor
                        editorRef={null}
                        bordered={false}
                        compactToolbar
                        markdown={descriptionValue}
                        translation={translateEditor}
                        placeholder={contentPlaceholder}
                        onChange={(markdown) => field.onChange(markdown)}
                      />
                    </div>
                  </FormControl>
                  <FormDescription />
                  <FormMessage />
                </FormItem>
              );
            }}
          />
          {mode !== 'memory' ? (
            <div
              className="mt-6 flex min-w-0 flex-col gap-6"
              data-testid="proposal-media"
            >
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium text-foreground">
                  {tMedia('signalFormMedia')}
                </p>
                <div role="group" aria-label={tMedia('signalFormMedia')}>
                  <SignalImagePicker
                    label={tMedia('signalFormImage')}
                    hint={tMedia('signalFormImageHint')}
                    accept={PROPOSAL_IMAGE_ACCEPT}
                    maxFiles={Math.max(
                      0,
                      UPLOADTHING_STANDARD_MAX_FILE_COUNT -
                        keptImages.length -
                        keptDocuments.length -
                        documentFiles.length,
                    )}
                    maxBytes={ALLOWED_IMAGE_FILE_SIZE}
                    files={imageFiles}
                    kept={keptImages}
                    disabled={isLoading}
                    onFilesChange={(files) => {
                      setImageFiles(files);
                      writeProposalAttachments(
                        keptImages,
                        files,
                        keptDocuments,
                        documentFiles,
                      );
                    }}
                    onKeptChange={(updated) => {
                      const images = updated.flatMap((item) => {
                        const media = agreementMediaItem(item);
                        return media ? [media] : [];
                      });
                      setKeptImages(images);
                      writeProposalAttachments(
                        images,
                        imageFiles,
                        keptDocuments,
                        documentFiles,
                      );
                    }}
                    beside={
                      <button
                        type="button"
                        aria-pressed={showVideo}
                        disabled={isLoading}
                        data-testid="proposal-video-toggle"
                        onClick={() => {
                          if (showVideo) {
                            form.setValue('videoUrl', '', {
                              shouldDirty: true,
                            });
                            form.clearErrors('videoUrl');
                          }
                          setShowVideo((open) => !open);
                        }}
                        style={{ width: 112, height: 112 }}
                        className={cn(
                          'flex flex-col items-center justify-center gap-2 border px-2',
                          showVideo
                            ? 'border-foreground bg-foreground text-background'
                            : 'border-border bg-background text-foreground hover:bg-neutral-2',
                        )}
                      >
                        <Video
                          className="size-5"
                          strokeWidth={1.5}
                          aria-hidden
                        />
                        <span className="text-center text-1 leading-tight">
                          {tMedia('signalFormMediaVideo')}
                        </span>
                      </button>
                    }
                  />
                </div>
              </div>
              {showVideo ? (
                <FormField
                  control={form.control}
                  name="videoUrl"
                  render={({ field }) => (
                    <FormItem data-testid="proposal-video-field">
                      <FormLabel className="text-foreground">
                        {tMedia('signalFormVideo')}
                      </FormLabel>
                      <FormControl>
                        <Input
                          type="url"
                          disabled={isLoading}
                          placeholder="https://"
                          value={field.value ?? ''}
                          onChange={(event) => field.onChange(event)}
                        />
                      </FormControl>
                      <FormDescription>
                        {tMedia('signalFormVideoHint')}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : null}
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium text-foreground">
                  {tMedia('signalFormAttachments')}
                </p>
                <AddAttachment
                  accept={PROPOSAL_DOCUMENT_ACCEPT}
                  maxFiles={Math.max(
                    0,
                    UPLOADTHING_STANDARD_MAX_FILE_COUNT -
                      keptImages.length -
                      keptDocuments.length -
                      imageFiles.length,
                  )}
                  maxBytes={ALLOWED_IMAGE_FILE_SIZE}
                  label={attachmentLabel}
                  value={[...keptDocuments, ...documentFiles]}
                  defaultAttachments={keptDocuments}
                  onChange={(files) => {
                    setDocumentFiles(files);
                    writeProposalAttachments(
                      keptImages,
                      imageFiles,
                      keptDocuments,
                      files,
                    );
                  }}
                  onExistingAttachmentsChange={(updated) => {
                    const documents = updated.flatMap((item) => {
                      const media = agreementMediaItem(item);
                      return media ? [media] : [];
                    });
                    setKeptDocuments(documents);
                    writeProposalAttachments(
                      keptImages,
                      imageFiles,
                      documents,
                      documentFiles,
                    );
                  }}
                />
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </>
  );
}
