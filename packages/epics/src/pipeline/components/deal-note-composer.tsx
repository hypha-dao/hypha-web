'use client';

import React from 'react';
import {
  type DealNoteAttachment,
  useAttachmentUpload,
  useJwt,
} from '@hypha-platform/core/client';
import { AddAttachment, Input, RichTextEditor } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { Video } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { SignalImagePicker } from '../../coherence/components/signal-image-picker';
import {
  SIGNAL_DOCUMENT_ACCEPT,
  SIGNAL_DOCUMENT_LIMIT,
  SIGNAL_IMAGE_ACCEPT,
  SIGNAL_IMAGE_LIMIT,
  SIGNAL_MEDIA_MAX_BYTES,
  SIGNAL_MEDIA_MAX_LABEL,
} from '../../coherence/utils/signal-media';
import {
  resolveSignalVideo,
  signalVideoLinkHost,
  signalVideoLinkProblem,
} from '../../coherence/utils/signal-video';
import { dealNoteUrlTransform } from '../lib/deal-notes-markdown';
import {
  takeDroppedNoteFiles,
  videoUrlFromDropText,
} from '../lib/deal-note-media';

const UPLOAD_BATCH = 5;

type DealNoteComposerProps = {
  markdown: string;
  images: DealNoteAttachment[];
  imageFiles: File[];
  documents: DealNoteAttachment[];
  documentFiles: File[];
  videoUrl: string;
  showVideo: boolean;
  disabled?: boolean;
  onMarkdownChange: (markdown: string) => void;
  onImagesChange: (images: DealNoteAttachment[]) => void;
  onImageFilesChange: (files: File[]) => void;
  onDocumentsChange: (documents: DealNoteAttachment[]) => void;
  onDocumentFilesChange: (files: File[]) => void;
  onVideoUrlChange: (videoUrl: string) => void;
  onShowVideoChange: (showVideo: boolean) => void;
};

function asNoteFiles(
  items: Array<string | { name?: string; url?: string }>,
): DealNoteAttachment[] {
  return items.flatMap((item) => {
    if (typeof item === 'string' || typeof item.url !== 'string') return [];
    const url = dealNoteUrlTransform(item.url);
    const name = item.name?.trim();
    if (!url || !name) return [];
    return [{ name, url }];
  });
}

function dropText(data: DataTransfer | null): string {
  if (!data) return '';
  try {
    return data.getData('text/uri-list') || data.getData('text/plain') || '';
  } catch {
    return '';
  }
}

export function DealNoteComposer({
  markdown,
  images,
  imageFiles,
  documents,
  documentFiles,
  videoUrl,
  showVideo,
  disabled = false,
  onMarkdownChange,
  onImagesChange,
  onImageFilesChange,
  onDocumentsChange,
  onDocumentFilesChange,
  onVideoUrlChange,
  onShowVideoChange,
}: DealNoteComposerProps) {
  const t = useTranslations('Pipeline');
  const tMedia = useTranslations('CoherenceTab');
  const tAgreementFlow = useTranslations('AgreementFlow');
  const [dragOver, setDragOver] = React.useState(false);
  const [dropError, setDropError] = React.useState<string | null>(null);
  const dragDepth = React.useRef(0);
  const translateEditor = React.useCallback(
    (
      key: string,
      defaultValue: string | undefined,
      interpolations?: Record<string, string | number>,
    ) => {
      const translationKey = `createAgreementBaseFields.editor.${key}`;
      if (
        typeof tAgreementFlow.has !== 'function' ||
        !tAgreementFlow.has(translationKey)
      ) {
        return defaultValue ?? key;
      }
      return tAgreementFlow(translationKey, interpolations);
    },
    [tAgreementFlow],
  );
  const videoProblem = showVideo ? signalVideoLinkProblem(videoUrl) : null;
  const reportOversized = (tooLarge: boolean) => {
    setDropError(
      tooLarge
        ? t('fields.fileTooLarge', { max: SIGNAL_MEDIA_MAX_LABEL })
        : null,
    );
  };
  const videoWarning =
    videoProblem === 'blocked'
      ? tMedia('signalFormVideoBlocked', {
          host: signalVideoLinkHost(videoUrl),
        })
      : videoProblem === 'too-long'
      ? tMedia('signalFormVideoTooLong')
      : videoProblem === 'unsupported'
      ? tMedia('signalFormVideoUnsupported')
      : null;

  const onDrop = (event: React.DragEvent<HTMLElement>) => {
    if (disabled) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    const incoming = event.dataTransfer?.files
      ? Array.from(event.dataTransfer.files)
      : [];
    if (incoming.length > 0) {
      const imagesTaken = takeDroppedNoteFiles(
        imageFiles,
        images.length,
        incoming,
        'image',
      );
      const documentsTaken = takeDroppedNoteFiles(
        documentFiles,
        documents.length,
        incoming,
        'document',
      );
      onImageFilesChange(imagesTaken.files);
      onDocumentFilesChange(documentsTaken.files);
      reportOversized(imagesTaken.tooLarge || documentsTaken.tooLarge);
    }
    const droppedVideo = videoUrlFromDropText(dropText(event.dataTransfer));
    if (droppedVideo) {
      onShowVideoChange(true);
      onVideoUrlChange(droppedVideo);
    }
  };

  return (
    <div
      className="flex w-full min-w-0 flex-col gap-3"
      data-testid="deal-note-composer"
    >
      <div className="overflow-hidden rounded-none border border-border bg-background-2 shadow-none focus-within:border-foreground">
        <RichTextEditor
          editorRef={null}
          bordered={false}
          compactToolbar
          editable={!disabled}
          markdown={markdown}
          translation={translateEditor}
          placeholder={t('fields.notesPlaceholder')}
          aria-label={t('fields.notes')}
          onChange={onMarkdownChange}
        />
      </div>
      <section
        className={cn(
          'flex flex-col gap-6',
          dragOver && 'ring-1 ring-foreground',
        )}
        data-testid="deal-note-media"
        onDragEnter={(event) => {
          if (disabled) return;
          event.preventDefault();
          dragDepth.current += 1;
          setDragOver(true);
        }}
        onDragOver={(event) => {
          if (disabled) return;
          event.preventDefault();
        }}
        onDragLeave={() => {
          dragDepth.current -= 1;
          if (dragDepth.current <= 0) {
            dragDepth.current = 0;
            setDragOver(false);
          }
        }}
        onDrop={onDrop}
      >
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-foreground">
            {tMedia('signalFormMedia')}
          </p>
          <div role="group" aria-label={tMedia('signalFormMedia')}>
            <SignalImagePicker
              label={tMedia('signalFormImage')}
              hint={tMedia('signalFormImageHint')}
              accept={SIGNAL_IMAGE_ACCEPT}
              maxFiles={Math.max(0, SIGNAL_IMAGE_LIMIT - images.length)}
              maxBytes={SIGNAL_MEDIA_MAX_BYTES}
              files={imageFiles}
              kept={images}
              onFilesChange={(files) => {
                if (!disabled) onImageFilesChange(files);
              }}
              onKeptChange={(updated) => {
                if (!disabled) onImagesChange(asNoteFiles(updated));
              }}
              disabled={disabled}
              onOversizedFiles={reportOversized}
              beside={
                <button
                  type="button"
                  aria-pressed={showVideo}
                  disabled={disabled}
                  data-testid="deal-note-video"
                  onClick={() => {
                    if (showVideo) onVideoUrlChange('');
                    onShowVideoChange(!showVideo);
                  }}
                  style={{ width: 112, height: 112 }}
                  className={cn(
                    'flex flex-col items-center justify-center gap-2 border px-2',
                    showVideo
                      ? 'border-foreground bg-foreground text-background'
                      : 'border-border bg-background text-foreground hover:bg-neutral-2',
                  )}
                >
                  <Video className="size-5" strokeWidth={1.5} aria-hidden />
                  <span className="text-center text-1 leading-tight">
                    {tMedia('signalFormMediaVideo')}
                  </span>
                </button>
              }
            />
          </div>
        </div>
        {showVideo ? (
          <label className="flex flex-col gap-2 text-sm font-medium text-foreground">
            {tMedia('signalFormVideo')}
            <Input
              type="url"
              disabled={disabled}
              placeholder="https://"
              value={videoUrl}
              data-testid="deal-note-video-url"
              onChange={(event) => onVideoUrlChange(event.target.value)}
            />
            <span className="text-sm font-normal text-muted-foreground">
              {tMedia('signalFormVideoHint')}
            </span>
            {videoWarning ? (
              <span
                role="alert"
                className="text-sm font-normal text-destructive"
                data-testid="deal-note-video-warning"
              >
                {videoWarning}
              </span>
            ) : null}
          </label>
        ) : null}
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-foreground">
            {tMedia('signalFormAttachments')}
          </p>
          <AddAttachment
            accept={SIGNAL_DOCUMENT_ACCEPT}
            maxFiles={Math.max(0, SIGNAL_DOCUMENT_LIMIT - documents.length)}
            maxBytes={SIGNAL_MEDIA_MAX_BYTES}
            label={tMedia('signalFormAttachmentsHint')}
            value={[...documents, ...documentFiles]}
            defaultAttachments={documents}
            disabled={disabled}
            onOversizedFiles={reportOversized}
            onChange={(files) => {
              if (!disabled) onDocumentFilesChange(files);
            }}
            onExistingAttachmentsChange={(updated) => {
              if (!disabled) onDocumentsChange(asNoteFiles(updated));
            }}
          />
        </div>
        {dropError ? (
          <span
            role="alert"
            className="text-sm font-normal text-destructive"
            data-testid="deal-note-drop-error"
          >
            {dropError}
          </span>
        ) : null}
      </section>
    </div>
  );
}

export function DealNoteMedia({
  images,
  documents,
  videoUrl,
}: {
  images: DealNoteAttachment[];
  documents: DealNoteAttachment[];
  videoUrl: string | null;
}) {
  const tMedia = useTranslations('CoherenceTab');
  const pictures = images.flatMap((file) => {
    const src = dealNoteUrlTransform(file.url);
    return src ? [{ ...file, src }] : [];
  });
  const problem = videoUrl ? signalVideoLinkProblem(videoUrl) : null;
  const video = videoUrl && !problem ? resolveSignalVideo(videoUrl) : null;
  const videoHref = videoUrl ? dealNoteUrlTransform(videoUrl) : null;
  if (pictures.length === 0 && documents.length === 0 && !videoHref) {
    return null;
  }
  return (
    <div className="flex flex-col gap-3" data-testid="deal-description-media">
      {pictures.length > 0 ? (
        <div
          className={pictures.length === 1 ? 'grid' : 'grid grid-cols-2 gap-2'}
          data-testid="deal-description-images"
        >
          {pictures.map((file) => (
            <img
              key={file.src}
              src={file.src}
              alt={file.name}
              className="max-h-56 w-full object-cover"
            />
          ))}
        </div>
      ) : null}
      {video?.kind === 'file' ? (
        <video
          src={video.src}
          controls
          className="max-h-72 w-full bg-black"
          data-testid="deal-description-video"
        />
      ) : video ? (
        <div
          className="relative w-full overflow-hidden bg-black pt-[56.25%]"
          data-testid="deal-description-video"
        >
          <iframe
            src={video.src}
            title={tMedia('signalFormVideo')}
            className="absolute inset-0 h-full w-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      ) : videoHref ? (
        <a
          href={videoHref}
          className="text-1 text-foreground underline decoration-foreground/30 underline-offset-[3px] hover:decoration-foreground"
          target="_blank"
          rel="noreferrer"
          data-testid="deal-description-video"
        >
          {videoHref}
        </a>
      ) : null}
      {documents.length > 0 ? (
        <ul
          className="m-0 flex list-none flex-col gap-1 p-0"
          data-testid="deal-description-attachments"
        >
          {documents.map((file) => {
            const href = dealNoteUrlTransform(file.url);
            if (!href) return null;
            return (
              <li key={href} className="min-w-0">
                <a
                  href={href}
                  className="text-1 text-foreground underline decoration-foreground/30 underline-offset-[3px] hover:decoration-foreground"
                  target="_blank"
                  rel="noreferrer"
                >
                  {file.name}
                </a>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

export class PartialDealNoteUploadError extends Error {
  readonly saved: DealNoteAttachment[];

  constructor(saved: DealNoteAttachment[]) {
    super('Attachment upload did not return every file.');
    this.name = 'PartialDealNoteUploadError';
    this.saved = saved;
  }
}

export async function uploadDealNoteFiles(
  files: File[],
  upload: (files: File[]) => Promise<
    | Array<{
        name?: string | null;
        ufsUrl?: string | null;
        url?: string | null;
      } | null>
    | undefined
  >,
): Promise<DealNoteAttachment[]> {
  if (files.length === 0) return [];
  const saved: DealNoteAttachment[] = [];
  for (let index = 0; index < files.length; index += UPLOAD_BATCH) {
    const batch = files.slice(index, index + UPLOAD_BATCH);
    let result: Awaited<ReturnType<typeof upload>>;
    try {
      result = await upload(batch);
    } catch (error) {
      if (error instanceof PartialDealNoteUploadError) throw error;
      throw new PartialDealNoteUploadError(saved);
    }
    if (!result || result.length !== batch.length) {
      throw new PartialDealNoteUploadError(saved);
    }
    for (let itemIndex = 0; itemIndex < result.length; itemIndex += 1) {
      const item = result[itemIndex];
      const url = item?.ufsUrl?.trim() || item?.url?.trim() || '';
      const safe = dealNoteUrlTransform(url);
      if (!safe) throw new PartialDealNoteUploadError(saved);
      saved.push({
        name: item?.name?.trim() || batch[itemIndex]?.name || 'attachment',
        url: safe,
      });
    }
  }
  return saved;
}

export function useDealNoteUpload() {
  const { jwt } = useJwt();
  const { upload, isUploading } = useAttachmentUpload({
    authorizationToken: jwt ?? undefined,
  });
  return { jwt, upload, isUploading };
}
