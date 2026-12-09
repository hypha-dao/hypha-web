'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  DEAL_NOTE_MARKDOWN_MAX,
  canonicalDealNote,
  packDealNote,
  unpackDealNote,
  useDealMutations,
  useDeals,
  usePipelineConfig,
  type Deal,
  type DealNoteAttachment,
} from '@hypha-platform/core/client';
import { Locale } from '@hypha-platform/i18n';
import { Button, Skeleton } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { Pencil } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import {
  signalVideoLinkHost,
  signalVideoLinkProblem,
} from '../../coherence/utils/signal-video';
import { useHumanChatPanel } from '../../common/human-chat-panel-context';
import { RecordPager } from '../../common/record-pager';
import type { UseMembers } from '../../spaces';
import { shouldClosePipelineDetailChat } from '../lib/deal-detail-chat';
import {
  DealNoteComposer,
  DealNoteMedia,
  PartialDealNoteUploadError,
  uploadDealNoteFiles,
  useDealNoteUpload,
} from './deal-note-composer';
import { DealNotesBody } from './deal-notes-body';
import { DealPanel } from './deal-panel';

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

const TITLE_CLASS =
  'm-0 min-w-0 text-balance text-[22px] font-medium leading-[1.2] tracking-[-0.02em] text-foreground [font-family:var(--font-family-heading)] sm:text-[24px]';

type DealDetailProps = {
  lang: Locale;
  spaceSlug: string;
  dealId: number;
  useMembers: UseMembers;
  humanChatEnabled?: boolean;
  /**
   * Display only: hide the description edit control. Default off, so the
   * main app is unchanged. Matches IntegratedBoard / KanbanBoard.
   */
  readOnly?: boolean;
};

type DealDescriptionProps = {
  notes: string | null;
  readOnly?: boolean;
  onSave: (notes: string | null) => Promise<unknown>;
};

function DealDescription({
  notes,
  readOnly = false,
  onSave,
}: DealDescriptionProps) {
  const t = useTranslations('Pipeline');
  const tMedia = useTranslations('CoherenceTab');
  const saved = React.useMemo(() => unpackDealNote(notes), [notes]);
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(saved.markdown);
  const [images, setImages] = React.useState(saved.images);
  const [imageFiles, setImageFiles] = React.useState<File[]>([]);
  const [documents, setDocuments] = React.useState(saved.documents);
  const [documentFiles, setDocumentFiles] = React.useState<File[]>([]);
  const [videoUrl, setVideoUrl] = React.useState(saved.videoUrl ?? '');
  const [showVideo, setShowVideo] = React.useState(Boolean(saved.videoUrl));
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const { jwt, upload } = useDealNoteUpload();
  const display = saved.markdown.trim();
  const hasContent = Boolean(
    display ||
      saved.images.length > 0 ||
      saved.documents.length > 0 ||
      saved.videoUrl,
  );

  const resetDraft = React.useCallback(() => {
    setDraft(saved.markdown);
    setImages(saved.images);
    setImageFiles([]);
    setDocuments(saved.documents);
    setDocumentFiles([]);
    setVideoUrl(saved.videoUrl ?? '');
    setShowVideo(Boolean(saved.videoUrl));
  }, [saved]);

  React.useEffect(() => {
    if (!editing) resetDraft();
  }, [editing, resetDraft]);

  const save = React.useCallback(async () => {
    if (draft.trim().length > DEAL_NOTE_MARKDOWN_MAX) {
      setError(t('saveFailed'));
      return;
    }
    const videoToStore = showVideo ? videoUrl.trim() : '';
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
    setSaving(true);
    setError(null);
    let nextImages = images;
    let nextDocuments = documents;
    try {
      if ((imageFiles.length > 0 || documentFiles.length > 0) && !jwt) {
        throw new Error('Authentication is required to upload attachments.');
      }
      if (imageFiles.length > 0) {
        try {
          const uploadedImages = await uploadDealNoteFiles(imageFiles, upload);
          nextImages = [...images, ...uploadedImages];
          setImages(nextImages);
          setImageFiles([]);
        } catch (error) {
          keepUploadedFiles(
            error,
            images,
            imageFiles,
            setImages,
            setImageFiles,
          );
          throw error;
        }
      }
      if (documentFiles.length > 0) {
        try {
          const uploadedDocuments = await uploadDealNoteFiles(
            documentFiles,
            upload,
          );
          nextDocuments = [...documents, ...uploadedDocuments];
          setDocuments(nextDocuments);
          setDocumentFiles([]);
        } catch (error) {
          keepUploadedFiles(
            error,
            documents,
            documentFiles,
            setDocuments,
            setDocumentFiles,
          );
          throw error;
        }
      }
      const next = packDealNote(draft, {
        images: nextImages,
        documents: nextDocuments,
        videoUrl: videoToStore || null,
      });
      if (next !== canonicalDealNote(notes)) {
        await onSave(next);
      }
      setEditing(false);
    } catch {
      setError(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }, [
    documentFiles,
    documents,
    draft,
    imageFiles,
    images,
    jwt,
    notes,
    onSave,
    showVideo,
    t,
    tMedia,
    upload,
    videoUrl,
  ]);

  if (readOnly) {
    if (!hasContent) return null;
    return (
      <div className="flex flex-col gap-3" data-testid="deal-description">
        {display ? <DealNotesBody source={saved.markdown} /> : null}
        <DealNoteMedia
          images={saved.images}
          documents={saved.documents}
          videoUrl={saved.videoUrl}
        />
      </div>
    );
  }

  if (editing) {
    return (
      <div className="flex w-full min-w-0 flex-col gap-2">
        <DealNoteComposer
          markdown={draft}
          images={images}
          imageFiles={imageFiles}
          documents={documents}
          documentFiles={documentFiles}
          videoUrl={videoUrl}
          showVideo={showVideo}
          disabled={saving}
          onMarkdownChange={setDraft}
          onImagesChange={setImages}
          onImageFilesChange={setImageFiles}
          onDocumentsChange={setDocuments}
          onDocumentFilesChange={setDocumentFiles}
          onVideoUrlChange={setVideoUrl}
          onShowVideoChange={setShowVideo}
        />
        {error ? (
          <p
            className="m-0 text-1 text-red-11"
            role="alert"
            data-testid="deal-description-save-error"
          >
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            colorVariant="neutral"
            size="sm"
            disabled={saving}
            onClick={() => {
              void save();
            }}
            data-testid="deal-description-save"
          >
            {saving ? t('saving') : t('save')}
          </Button>
          <Button
            type="button"
            variant="outline"
            colorVariant="neutral"
            size="sm"
            disabled={saving}
            onClick={() => {
              resetDraft();
              setError(null);
              setEditing(false);
            }}
            data-testid="deal-description-cancel"
          >
            {t('cancel')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full min-w-0 items-center gap-3">
      {hasContent ? (
        <div
          className="flex min-w-0 flex-1 flex-col gap-3"
          data-testid="deal-description"
        >
          {display ? <DealNotesBody source={saved.markdown} /> : null}
          <DealNoteMedia
            images={saved.images}
            documents={saved.documents}
            videoUrl={saved.videoUrl}
          />
        </div>
      ) : (
        <div className="min-w-0 flex-1" aria-hidden />
      )}
      <Button
        type="button"
        variant="outline"
        colorVariant="neutral"
        size="sm"
        className="ml-auto shrink-0 self-start"
        onClick={() => {
          resetDraft();
          setEditing(true);
        }}
        data-testid="deal-edit-description"
      >
        <Pencil className="size-3" aria-hidden />
        {t('edit')}
      </Button>
    </div>
  );
}

function dealPath(lang: string, spaceSlug: string, dealId: number) {
  return `/${lang}/dho/${spaceSlug}/pipeline/deal/${dealId}`;
}

function boardPath(lang: string, spaceSlug: string) {
  return `/${lang}/dho/${spaceSlug}/pipeline`;
}

export function DealDetail({
  lang,
  spaceSlug,
  dealId,
  useMembers,
  humanChatEnabled = true,
  readOnly = false,
}: DealDetailProps) {
  const t = useTranslations('Pipeline');
  const format = useFormatter();
  const router = useRouter();
  const { deals, isLoading, error, refresh } = useDeals({ spaceSlug });
  const { patchDeal } = useDealMutations(spaceSlug);
  const { tracks, stages, itemSingular } = usePipelineConfig(spaceSlug);
  const deal = deals.find((item) => item.id === dealId) ?? null;
  const {
    mode: chatMode,
    coherenceChannel,
    coherenceSlug: chatSlug,
    openCoherenceChat,
    closeCoherenceChat,
    closeHumanChatPanel,
  } = useHumanChatPanel();

  const neighbors = React.useMemo(() => {
    const ordered = [...deals].sort(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime(),
    );
    const index = ordered.findIndex((item) => item.id === dealId);
    const previous = index > 0 ? ordered[index - 1] : null;
    const next =
      index >= 0 && index < ordered.length - 1 ? ordered[index + 1] : null;
    return {
      previousHref: previous ? dealPath(lang, spaceSlug, previous.id) : null,
      nextHref: next ? dealPath(lang, spaceSlug, next.id) : null,
    };
  }, [dealId, deals, lang, spaceSlug]);

  const openChat = React.useCallback(
    (item: Deal) => {
      openCoherenceChat(
        item.chatRoomId ?? null,
        item.title,
        String(item.id),
        unpackDealNote(item.notes).markdown || null,
        spaceSlug,
        { channel: 'pipeline' },
      );
    },
    [openCoherenceChat, spaceSlug],
  );

  const openedDealId = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (!humanChatEnabled || !deal) return;
    if (openedDealId.current === deal.id) return;
    openedDealId.current = deal.id;
    openChat(deal);
  }, [deal, humanChatEnabled, openChat]);

  const chatRef = React.useRef({
    mode: chatMode,
    channel: coherenceChannel,
    slug: chatSlug,
    closeCoherenceChat,
    closeHumanChatPanel,
  });
  chatRef.current = {
    mode: chatMode,
    channel: coherenceChannel,
    slug: chatSlug,
    closeCoherenceChat,
    closeHumanChatPanel,
  };
  const closeOpenedChat = React.useCallback(() => {
    const current = chatRef.current;
    if (
      !shouldClosePipelineDetailChat({
        mode: current.mode,
        channel: current.channel,
        chatSlug: current.slug,
        dealId,
      })
    ) {
      return;
    }
    current.closeCoherenceChat();
    current.closeHumanChatPanel();
  }, [dealId]);
  React.useLayoutEffect(() => {
    return () => {
      closeOpenedChat();
    };
  }, [closeOpenedChat]);

  const boardHref = boardPath(lang, spaceSlug);
  const [isRetrying, setIsRetrying] = React.useState(false);
  const retryLoad = React.useCallback(async () => {
    setIsRetrying(true);
    try {
      await refresh();
    } finally {
      setIsRetrying(false);
    }
  }, [refresh]);

  if (!deal) {
    if (isLoading) {
      return (
        <div className="flex flex-col gap-4" aria-busy>
          <Skeleton loading className="h-4 w-40 rounded-none" />
          <Skeleton loading className="h-40 w-full rounded-none" />
        </div>
      );
    }
    if (error) {
      return (
        <div
          role="alert"
          className="craft-card flex flex-col items-center gap-3 px-4 py-8 text-center"
        >
          <p className="m-0 text-1 text-muted-foreground">
            {t('configLoadFailed')}
          </p>
          <Button
            type="button"
            variant="outline"
            colorVariant="neutral"
            size="sm"
            disabled={isRetrying}
            onClick={() => void retryLoad()}
          >
            {t('retry')}
          </Button>
        </div>
      );
    }
    return (
      <p className="craft-card px-4 py-8 text-center text-1 text-muted-foreground">
        {t('notFound', { item: itemSingular })}
      </p>
    );
  }

  const track =
    tracks.find((item) => item.slug === deal.pipelineSwimlane)?.name ??
    deal.pipelineSwimlane;
  const stage =
    stages.find((item) => item.slug === deal.pipelineStatus)?.name ??
    deal.pipelineStatus;
  const value = `${deal.currency}${format.number(deal.value)}`;

  return (
    <div
      className="flex w-full min-w-0 flex-col gap-6 py-2"
      data-testid="deal-detail"
    >
      <article className="craft-card flex min-w-0 flex-col gap-5 p-4">
        <header className="flex min-w-0 flex-col gap-3">
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
            <h1 className={TITLE_CLASS}>{deal.title}</h1>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
              <RecordPager
                listHref={boardHref}
                listLabel={t('backToBoard')}
                listTestId="deal-back-to-board"
                previousHref={neighbors.previousHref}
                nextHref={neighbors.nextHref}
                previousLabel={t('detailPrevious', { item: itemSingular })}
                nextLabel={t('detailNext', { item: itemSingular })}
                previousTestId="deal-previous"
                nextTestId="deal-next"
              />
              {humanChatEnabled ? (
                <Button
                  type="button"
                  variant="outline"
                  colorVariant="neutral"
                  size="sm"
                  onClick={() => openChat(deal)}
                >
                  {t('discussion')}
                </Button>
              ) : null}
            </div>
          </div>
          <p className="m-0 flex flex-wrap gap-x-3 gap-y-1 text-1 text-muted-foreground">
            <span>{track}</span>
            <span>{stage}</span>
            <span>{value}</span>
            <span className="capitalize">{deal.priority}</span>
          </p>
        </header>
        <DealDescription
          notes={deal.notes}
          readOnly={readOnly}
          onSave={(notes) => patchDeal(deal.id, { notes })}
        />
        <Link
          href={boardHref}
          className={cn(
            'w-fit text-1 text-muted-foreground underline decoration-foreground/30 underline-offset-[3px] hover:text-foreground',
          )}
        >
          {t('backToBoard')}
        </Link>
      </article>
      <section className="craft-card min-w-0">
        <DealPanel
          spaceSlug={spaceSlug}
          dealId={dealId}
          useMembers={useMembers}
          onDeleted={() => router.push(boardHref)}
        />
      </section>
    </div>
  );
}
