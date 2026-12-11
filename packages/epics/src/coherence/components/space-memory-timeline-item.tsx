'use client';

import type { SpaceMemoryItem } from '@hypha-platform/core/client';
import {
  deriveSpaceMemoryDisplayTitle,
  looksLikeTechnicalSpaceMemoryName,
  useMatrix,
} from '@hypha-platform/core/client';
import { cn } from '@hypha-platform/ui-utils';
import { ExternalLink, FileIcon, Image as ImageIcon, Play } from 'lucide-react';
import React, { useMemo } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import {
  resolveSignalVideo,
  signalVideoPoster,
  vimeoPosterRequest,
} from '../utils/signal-video';
import { ResolvedCallTranscriptExcerpt } from './resolved-call-transcript-excerpt';
import { SpaceMemoryCallRecordingPlayer } from './space-memory-call-recording-player';

/** Static preview when call recording URL is not yet openable. */
function CallRecordingStaticPreview({
  src,
  poster,
  variant,
  playLabel,
}: {
  src: string;
  poster?: string | null;
  variant: 'video' | 'audio';
  playLabel: string;
}) {
  return (
    <div className="relative flex h-full w-full items-center justify-center bg-black">
      {variant === 'video' ? (
        <video
          src={src}
          poster={poster ?? undefined}
          muted
          playsInline
          preload="metadata"
          className="h-full w-full object-cover"
        >
          <track kind="captions" />
        </video>
      ) : (
        <audio src={src} preload="metadata" className="sr-only">
          <track kind="captions" />
        </audio>
      )}
      <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white ring-1 ring-white/15">
          <Play className="h-5 w-5 fill-current" aria-hidden />
        </span>
      </span>
      <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/50 px-2 py-1 text-[10px] font-medium text-white/90">
        <span className="line-clamp-1">{playLabel}</span>
      </span>
    </div>
  );
}

/** Preview crop on the paper. The list edge is the only rule. */
const MEDIA_SHELL =
  'relative aspect-[16/10] w-full shrink-0 overflow-hidden bg-transparent';

function isSafeAssetUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function isMxcUrl(url: string): boolean {
  return url.trim().startsWith('mxc://');
}

function looksLikePdf(name: string, url: string): boolean {
  return /\.pdf(\?|#|$)/i.test(name) || /\.pdf(\?|#|$)/i.test(url);
}

let didConfigurePdfWorker = false;

async function loadPdfJsWithWorker() {
  const pdfJs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (!didConfigurePdfWorker) {
    try {
      const workerUrl = new URL(
        'pdfjs-dist/legacy/build/pdf.worker.mjs',
        import.meta.url,
      ).toString();
      pdfJs.GlobalWorkerOptions.workerSrc = workerUrl;
    } catch {
      // Keep default worker resolution if URL construction fails.
    }
    didConfigurePdfWorker = true;
  }
  return pdfJs;
}

export function humanizeAssetName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return name;
  const sanitized = trimmed
    .replace(/[_-]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s.()]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return sanitized || name;
}

function PdfPreview({
  src,
  fallbackLabel,
  unavailableLabel,
}: {
  src: string;
  fallbackLabel: string;
  unavailableLabel: string;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [renderState, setRenderState] = React.useState<
    'loading' | 'ready' | 'embed' | 'error'
  >('loading');

  React.useEffect(() => {
    let cancelled = false;
    let loadingTask: { destroy: () => void } | null = null;
    let pdf: { destroy: () => Promise<void> } | null = null;

    async function renderFirstPage(): Promise<void> {
      try {
        setRenderState('loading');
        const pdfJs = await loadPdfJsWithWorker();
        const request: Parameters<typeof pdfJs.getDocument>[0] = {
          url: src,
          verbosity: 0,
        };
        const task = pdfJs.getDocument(request);
        loadingTask = task;
        const loadedPdf = await task.promise;
        pdf = loadedPdf;
        const page = await loadedPdf.getPage(1);

        const baseViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(2, Math.max(0.6, 900 / baseViewport.width));
        const viewport = page.getViewport({ scale });
        const pixelRatio = window.devicePixelRatio || 1;
        const canvas = canvasRef.current;
        const context = canvas?.getContext('2d');

        if (!canvas || !context || cancelled) return;

        canvas.width = Math.max(1, Math.floor(viewport.width * pixelRatio));
        canvas.height = Math.max(1, Math.floor(viewport.height * pixelRatio));
        canvas.style.width = `${Math.max(1, Math.floor(viewport.width))}px`;
        canvas.style.height = `${Math.max(1, Math.floor(viewport.height))}px`;
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

        await page.render({ canvas, canvasContext: context, viewport }).promise;

        if (!cancelled) {
          setRenderState('ready');
        }
      } catch {
        if (!cancelled) {
          // Fallback to native PDF embed if canvas pipeline fails.
          setRenderState('embed');
        }
      } finally {
        await pdf?.destroy().catch(() => undefined);
      }
    }

    void renderFirstPage();
    return () => {
      cancelled = true;
      loadingTask?.destroy?.();
    };
  }, [src]);

  if (renderState === 'embed') {
    return (
      <object
        data={src}
        type="application/pdf"
        aria-label={fallbackLabel}
        className="h-full w-full"
      >
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-2 text-muted-foreground">
          <FileIcon className="h-7 w-7 opacity-60" strokeWidth={1.25} />
          <span className="line-clamp-2 text-center text-[10px]">
            {unavailableLabel}
          </span>
        </div>
      </object>
    );
  }

  if (renderState === 'error') {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-2 text-muted-foreground">
        <FileIcon className="h-7 w-7 opacity-60" strokeWidth={1.25} />
        <span className="line-clamp-2 text-center text-[10px]">
          {unavailableLabel}
        </span>
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-muted/10">
      <canvas
        ref={canvasRef}
        aria-label={fallbackLabel}
        className={cn(
          'max-h-full max-w-full object-contain',
          renderState === 'ready' ? 'opacity-100' : 'opacity-0',
        )}
      />
      {renderState === 'loading' ? (
        <div className="absolute inset-0 flex h-full w-full flex-col items-center justify-center gap-2 px-2 text-muted-foreground">
          <FileIcon
            className="h-7 w-7 animate-pulse opacity-60"
            strokeWidth={1.25}
          />
          <span className="line-clamp-2 text-center text-[10px]">
            {fallbackLabel}
          </span>
        </div>
      ) : null}
    </div>
  );
}

type MatrixClientLike = NonNullable<ReturnType<typeof useMatrix>['client']>;

function resolveMxcUrls(
  client: MatrixClientLike | null,
  mxc: string,
): { download: string | null; preview: string | null } {
  if (!client || !mxc.startsWith('mxc://')) {
    return { download: null, preview: null };
  }
  const download =
    client.mxcUrlToHttp(
      mxc,
      undefined,
      undefined,
      undefined,
      true,
      false,
      false,
    ) ?? null;
  const preview =
    client.mxcUrlToHttp(mxc, 800, 600, 'scale', true, false, false) ?? null;
  return { download, preview };
}

type SpaceMemoryTimelineItemProps = {
  item: SpaceMemoryItem;
  contextLine: string;
  matrixChatRoomId?: string | null;
  openLabel: string;
};

/**
 * Horizontal timeline tile: dot + time + context + preview (Human Chat–style) + filename.
 * Matrix-backed rows use `mxc://` — resolved to HTTPS via the same Matrix client as Human Chat.
 */
export function SpaceMemoryTimelineItem({
  item,
  contextLine,
  matrixChatRoomId = null,
  openLabel,
}: SpaceMemoryTimelineItemProps) {
  const t = useTranslations('CoherenceTab');
  const format = useFormatter();
  const { client, isMatrixAvailable } = useMatrix();
  const uploaded = useMemo(() => {
    const parsed = new Date(item.uploadedAt);
    if (Number.isNaN(parsed.getTime())) return '';
    return format.dateTime(parsed, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }, [format, item.uploadedAt]);
  const displayName = useMemo(
    () =>
      deriveSpaceMemoryDisplayTitle({
        source: item.source,
        name: item.name,
        contextTitle: item.context.contextTitle,
        textExcerpt: item.context.textExcerpt,
        documentTitle: item.context.documentTitle,
      }),
    [item],
  );
  const [imageFailed, setImageFailed] = React.useState(false);
  const linkedVideo =
    item.kind === 'video' ? resolveSignalVideo(item.url) : null;
  const vimeoPosterReq = linkedVideo ? vimeoPosterRequest(linkedVideo) : null;
  const vimeoPosterIdKey = vimeoPosterReq?.id ?? null;
  const vimeoPosterHashKey = vimeoPosterReq?.hash ?? null;
  const [vimeoPoster, setVimeoPoster] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!vimeoPosterIdKey) return;
    const controller = new AbortController();
    const load = async () => {
      const params = new URLSearchParams({ id: vimeoPosterIdKey });
      if (vimeoPosterHashKey) params.set('h', vimeoPosterHashKey);
      const response = await fetch(`/api/v1/video-poster?${params}`, {
        signal: controller.signal,
      });
      if (!response.ok) return;
      const body = (await response.json()) as { thumbnail?: unknown };
      if (typeof body.thumbnail === 'string' && body.thumbnail) {
        setVimeoPoster(body.thumbnail);
      }
    };
    void load().catch((error: unknown) => {
      if (controller.signal.aborted) return;
      console.error('[SpaceMemory] vimeo poster failed', error);
    });
    return () => controller.abort();
  }, [vimeoPosterHashKey, vimeoPosterIdKey]);
  /** After a scaled thumbnail fails, retry full media (Synapse sometimes fails thumbnailing only). */
  const [matrixImagePhase, setMatrixImagePhase] = React.useState<
    'preview' | 'full'
  >('preview');

  const mxc = isMxcUrl(item.url) ? item.url.trim() : null;
  const { download: mxcDownload, preview: mxcPreview } = useMemo(
    () =>
      mxc ? resolveMxcUrls(client, mxc) : { download: null, preview: null },
    [client, mxc],
  );

  const matrixThumbDistinct = Boolean(
    mxcPreview && mxcDownload && mxcPreview !== mxcDownload,
  );

  React.useEffect(() => {
    setImageFailed(false);
    setMatrixImagePhase('preview');
  }, [mxc, client, item.id]);

  const httpSafe = isSafeAssetUrl(item.url);
  const imageSrcForMatrix =
    item.kind === 'image' && mxc
      ? matrixImagePhase === 'preview' && matrixThumbDistinct
        ? mxcPreview
        : mxcDownload
      : null;
  const videoSrcForMatrix = item.kind === 'video' ? mxcDownload : null;
  const pdfSrc =
    looksLikePdf(item.name, item.url) && (mxc ? mxcDownload : httpSafe)
      ? mxc
        ? mxcDownload
        : item.url
      : null;
  const openHref = mxc ? mxcDownload : item.url;
  const isMemoryBody =
    item.source === 'memory' && item.url.startsWith('memory://document/');
  const isCallTranscriptBody =
    item.source === 'call_transcript' &&
    item.url.startsWith('memory://call_transcript/');
  const canOpen = Boolean(
    !isMemoryBody &&
      !isCallTranscriptBody &&
      openHref &&
      isSafeAssetUrl(openHref),
  );
  const cardTitle =
    isMemoryBody && item.context.documentTitle?.trim()
      ? item.context.documentTitle.trim()
      : displayName;

  const isCallRecording = item.source === 'call_recording';
  const callRecordingFallbackTitle = deriveSpaceMemoryDisplayTitle({
    source: 'call_recording',
    name: '',
  });
  const showCallRecordingTitle =
    isCallRecording &&
    displayName.trim() !== callRecordingFallbackTitle &&
    !looksLikeTechnicalSpaceMemoryName(displayName);
  const openLinkLabel = isCallRecording
    ? t('spaceMemoryPlayCallRecording')
    : t('openDocument');

  const emptyMediaIcon = (
    <div className="flex h-full w-full items-center justify-center text-muted-foreground">
      <FileIcon className="h-8 w-8 opacity-60" strokeWidth={1.25} />
    </div>
  );

  const thumbPreview = (() => {
    if (isMemoryBody || isCallTranscriptBody) {
      const excerpt =
        item.context.textExcerpt?.trim() ||
        item.context.documentTitle?.trim() ||
        displayName;
      return (
        <div className="absolute inset-0 flex flex-col justify-start overflow-hidden px-3 py-2.5 text-left">
          {isCallTranscriptBody ? (
            <ResolvedCallTranscriptExcerpt
              excerpt={excerpt}
              roomId={matrixChatRoomId}
              className="line-clamp-5 whitespace-pre-wrap text-1 leading-relaxed text-foreground/90"
            />
          ) : (
            <p className="line-clamp-5 whitespace-pre-wrap text-1 leading-relaxed text-foreground/90">
              {excerpt}
            </p>
          )}
        </div>
      );
    }
    if (mxc) {
      if (looksLikePdf(item.name, item.url) && pdfSrc) {
        return (
          <PdfPreview
            src={pdfSrc}
            fallbackLabel={displayName}
            unavailableLabel={t('spaceMemoryPdfPreviewUnavailable')}
          />
        );
      }
      if (!isMatrixAvailable || !client) {
        return (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-3 text-center text-[10px] text-muted-foreground">
            <FileIcon className="h-8 w-8 opacity-60" strokeWidth={1.25} />
            <span className="line-clamp-2">
              {t('spaceMemoryMatrixPreviewNeedsChat')}
            </span>
          </div>
        );
      }
      if (isCallRecording && mxcDownload) {
        return (
          <CallRecordingStaticPreview
            src={mxcDownload}
            poster={mxcPreview}
            variant={item.kind === 'video' ? 'video' : 'audio'}
            playLabel={t('spaceMemoryPlayCallRecording')}
          />
        );
      }
      if (item.kind === 'image' && !imageFailed) {
        const src = imageSrcForMatrix;
        if (!src) return emptyMediaIcon;
        return (
          <img
            key={`${item.id}-${matrixImagePhase}`}
            src={src}
            alt=""
            className="h-full w-full object-cover"
            loading="lazy"
            onError={() => {
              if (
                matrixImagePhase === 'preview' &&
                matrixThumbDistinct &&
                mxcDownload
              ) {
                setMatrixImagePhase('full');
                return;
              }
              setImageFailed(true);
            }}
          />
        );
      }
      if (item.kind === 'image' && imageFailed) {
        return (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-3 text-muted-foreground">
            <ImageIcon className="h-7 w-7 opacity-60" strokeWidth={1.25} />
            <span className="line-clamp-2 text-center text-[10px]">
              {displayName}
            </span>
          </div>
        );
      }
      if (item.kind === 'video' && videoSrcForMatrix) {
        return (
          <div className="relative h-full w-full">
            <video
              src={videoSrcForMatrix}
              poster={mxcPreview ?? undefined}
              muted
              playsInline
              preload="metadata"
              className="h-full w-full object-cover bg-black"
            >
              <track kind="captions" />
            </video>
            <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-1 bg-black/50 px-2 py-1 text-[10px] font-medium text-white/90">
              <Play className="h-3 w-3 shrink-0" aria-hidden />
              <span className="line-clamp-1">
                {t('spaceMemoryMatrixVideoPlayHint')}
              </span>
            </span>
          </div>
        );
      }
      return emptyMediaIcon;
    }

    if (!httpSafe) return emptyMediaIcon;
    if (isCallRecording) {
      return (
        <CallRecordingStaticPreview
          src={item.url}
          variant={item.kind === 'video' ? 'video' : 'audio'}
          playLabel={t('spaceMemoryPlayCallRecording')}
        />
      );
    }
    if (item.kind === 'image' && !imageFailed) {
      if (looksLikePdf(item.name, item.url)) {
        return pdfSrc ? (
          <PdfPreview
            src={pdfSrc}
            fallbackLabel={displayName}
            unavailableLabel={t('spaceMemoryPdfPreviewUnavailable')}
          />
        ) : (
          emptyMediaIcon
        );
      }
      return (
        <img
          src={item.url}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => setImageFailed(true)}
        />
      );
    }
    if (item.kind === 'image' && imageFailed) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-3 text-muted-foreground">
          <ImageIcon className="h-7 w-7 opacity-60" strokeWidth={1.25} />
          <span className="line-clamp-2 text-center text-[10px]">
            {displayName}
          </span>
        </div>
      );
    }
    if (item.kind === 'video') {
      const linked = resolveSignalVideo(item.url);
      if (linked && linked.kind !== 'file') {
        const poster = signalVideoPoster(linked) ?? vimeoPoster;
        return (
          <div className="relative flex h-full w-full items-center justify-center bg-black">
            {poster ? (
              <img src={poster} alt="" className="h-full w-full object-cover" />
            ) : null}
            <Play className="absolute h-8 w-8 text-white" aria-hidden />
          </div>
        );
      }
      return (
        <video
          src={linked?.kind === 'file' ? linked.src : item.url}
          muted
          playsInline
          preload="none"
          className="h-full w-full object-cover bg-black"
        >
          <track kind="captions" />
        </video>
      );
    }
    if (item.kind === 'document' && looksLikePdf(item.name, item.url)) {
      return pdfSrc ? (
        <PdfPreview
          src={pdfSrc}
          fallbackLabel={displayName}
          unavailableLabel={t('spaceMemoryPdfPreviewUnavailable')}
        />
      ) : (
        emptyMediaIcon
      );
    }
    return emptyMediaIcon;
  })();

  const linkClass =
    'group/open flex min-w-0 flex-col gap-2 rounded-none outline-none focus-visible:ring-1 focus-visible:ring-ring';
  const openRowClass =
    'inline-flex items-center gap-1 text-1 text-muted-foreground transition-colors group-hover/open:text-foreground';

  const sourceLabel = (() => {
    if (item.source === 'memory') return t('spaceMemory');
    if (item.source === 'proposal_upload') return t('spaceMemoryProposals');
    if (item.source === 'matrix_chat') return t('spaceMemoryConversations');
    if (item.source === 'discussion_summary')
      return t('spaceMemoryConversations');
    if (item.source === 'call_transcript')
      return t('spaceMemoryCallTranscriptExcerpt');
    if (item.source === 'call_recording') return t('spaceMemoryCalls');
    return t('spaceMemory');
  })();

  const showTitle = !isCallRecording || showCallRecordingTitle;
  const isEmptyMark = thumbPreview === emptyMediaIcon;
  const preview = isEmptyMark ? (
    <div className="craft-empty-mark" aria-hidden>
      <FileIcon className="size-3.5" strokeWidth={1.25} />
    </div>
  ) : (
    <div className={MEDIA_SHELL}>{thumbPreview}</div>
  );

  return (
    <li className="craft-card-interactive group flex min-w-0 flex-col gap-2.5 p-3.5 dark:bg-background-5">
      <div className="flex min-h-5 min-w-0 items-center justify-between gap-2">
        <span className="craft-meta truncate text-[11px] font-medium">
          {sourceLabel}
        </span>
        <time
          dateTime={item.uploadedAt}
          className="craft-meta shrink-0 text-[11px] tabular-nums"
        >
          {uploaded}
        </time>
      </div>

      <div className="flex min-h-[2.75rem] min-w-0 flex-col gap-0.5">
        {showTitle ? (
          <p className="line-clamp-2 text-3 font-medium leading-snug tracking-tight text-foreground">
            {cardTitle}
          </p>
        ) : null}
        <p className="craft-meta line-clamp-1 leading-snug">{contextLine}</p>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        {isCallRecording && canOpen && openHref ? (
          <SpaceMemoryCallRecordingPlayer
            src={openHref}
            poster={mxcPreview}
            variant={item.kind === 'video' ? 'video' : 'audio'}
            title={cardTitle}
            contextLine={contextLine}
            openHref={openHref}
            thumbShellClass={MEDIA_SHELL}
          />
        ) : canOpen ? (
          <a
            href={openHref!}
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
            aria-label={isCallRecording ? openLinkLabel : openLabel}
          >
            {preview}
            <span className={openRowClass}>
              <span>{openLinkLabel}</span>
              <ExternalLink className="h-3 w-3 shrink-0 opacity-50" />
            </span>
          </a>
        ) : (
          <div
            className="flex flex-col gap-2"
            title={mxc && !canOpen ? t('spaceMemoryMatrixOpenHint') : undefined}
          >
            {preview}
          </div>
        )}
      </div>
    </li>
  );
}
