'use client';

import {
  ENERGY_SPACE_THEME,
  HYPHA_SAVED_THEME,
  activeSpaceThemeChoice,
  fitBrandTheme,
  resolveSpaceThemePaint,
  type SpaceTheme,
  type SpaceThemeTemplate,
} from '@hypha-platform/core/space/theme';
import { AddAttachment, Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { Video } from 'lucide-react';
import { useTranslations } from 'next-intl';
import * as React from 'react';
import { mutate } from 'swr';
import { spaceBySlugKey } from '@hypha-platform/core/swr-keys';
import { SignalImagePicker } from '../../coherence/components/signal-image-picker';
import {
  readSpaceThemeDraft,
  writeSpaceThemeDraft,
} from '../utils/space-theme-draft';
import { useSpaceThemePreview } from './space-theme-preview';

const THEME_IMAGE_COUNT = 4;
const THEME_DOCUMENT_COUNT = 4;
/**
 * Screenshots are compressed before the propose call. Allow a generous pick
 * size so several Mac screenshots can be added; documents stay smaller because
 * they are sent as base64 in the request body.
 */
const THEME_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const THEME_DOCUMENT_MAX_BYTES = 1_000_000;
const THEME_IMAGE_ACCEPT =
  'image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif';
const THEME_DOCUMENT_ACCEPT =
  '.pdf,.txt,.csv,.md,application/pdf,text/plain,text/csv,text/markdown';

type SpaceThemeControlProps = {
  spaceId: number;
  spaceSlug: string;
  savedTheme: SpaceTheme | null;
  energyEnabled: boolean;
  authToken?: string | null;
};

const CHOICES: SpaceThemeTemplate[] = ['hypha', 'energy', 'brand'];

const PROPOSAL_ERRORS = {
  link_private: 'linkInvalid',
  link_redirect: 'linkRedirect',
  link_unread: 'linkUnread',
  link_too_large: 'linkTooLarge',
  theme_empty: 'themeEmpty',
  theme_unavailable: 'themeUnavailable',
  theme_failed: 'themeFailed',
  theme_unreadable: 'themeUnreadable',
  propose_failed: 'proposeError',
} as const;

function savedThemeMatches(
  saved: SpaceTheme | null | undefined,
  wanted: SpaceTheme | null,
): boolean {
  if (wanted === null) return saved == null;
  if (!saved) return false;
  return (
    saved.template === wanted.template &&
    saved.button === wanted.button &&
    (saved.accent ?? '') === (wanted.accent ?? '') &&
    (saved.accentDeep ?? '') === (wanted.accentDeep ?? '') &&
    (saved.paper ?? '') === (wanted.paper ?? '') &&
    (saved.ink ?? '') === (wanted.ink ?? '') &&
    (saved.fontHeading ?? '') === (wanted.fontHeading ?? '') &&
    (saved.fontBody ?? '') === (wanted.fontBody ?? '') &&
    (saved.card ?? '') === (wanted.card ?? '') &&
    (saved.labelCase ?? '') === (wanted.labelCase ?? '') &&
    (saved.paperDark ?? '') === (wanted.paperDark ?? '') &&
    (saved.inkDark ?? '') === (wanted.inkDark ?? '') &&
    (saved.accentEnd ?? '') === (wanted.accentEnd ?? '') &&
    (saved.selection ?? '') === (wanted.selection ?? '') &&
    (saved.selectionDark ?? '') === (wanted.selectionDark ?? '') &&
    (saved.panel ?? '') === (wanted.panel ?? '') &&
    (saved.panelDark ?? '') === (wanted.panelDark ?? '') &&
    (saved.line ?? '') === (wanted.line ?? '') &&
    (saved.lineDark ?? '') === (wanted.lineDark ?? '') &&
    (saved.muted ?? '') === (wanted.muted ?? '') &&
    (saved.mutedDark ?? '') === (wanted.mutedDark ?? '') &&
    (saved.input ?? '') === (wanted.input ?? '') &&
    (saved.inputDark ?? '') === (wanted.inputDark ?? '') &&
    (saved.raised ?? '') === (wanted.raised ?? '') &&
    (saved.raisedDark ?? '') === (wanted.raisedDark ?? '') &&
    (saved.toggle ?? '') === (wanted.toggle ?? '') &&
    (saved.toggleDark ?? '') === (wanted.toggleDark ?? '')
  );
}

const THEME_IMAGE_LIMIT = 500_000;
/** Matches the propose API note cap. The box stays three rows and scrolls. */
const THEME_NOTE_MAX = 8000;

function canvasJpegFromSource(
  source: CanvasImageSource,
  width: number,
  height: number,
  maxEdge: number,
  quality: number,
): string {
  const longest = Math.max(width, height);
  const scale = longest > 0 ? Math.min(1, maxEdge / longest) : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) return '';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '';
}

function jpegFromDrawnSource(
  source: CanvasImageSource,
  width: number,
  height: number,
): { mediaType: string; dataBase64: string } {
  let data = canvasJpegFromSource(source, width, height, 1400, 0.72);
  if (data.length > THEME_IMAGE_LIMIT) {
    data = canvasJpegFromSource(source, width, height, 960, 0.6);
  }
  if (data.length > THEME_IMAGE_LIMIT) {
    data = canvasJpegFromSource(source, width, height, 720, 0.5);
  }
  if (!data || data.length > THEME_IMAGE_LIMIT) {
    throw new Error('propose_failed');
  }
  return { mediaType: 'image/jpeg', dataBase64: data };
}

/** Prefer createImageBitmap — more reliable for large Mac screenshots than Image(). */
async function readThemeImageViaBitmap(
  file: File,
): Promise<{ mediaType: string; dataBase64: string }> {
  const bitmap = await createImageBitmap(file);
  try {
    return jpegFromDrawnSource(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

/** Fallback still re-encodes to JPEG so original bytes never leave the panel. */
async function readThemeImageViaHtmlImage(
  file: File,
): Promise<{ mediaType: string; dataBase64: string }> {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('propose_failed'));
      element.src = url;
    });
    return jpegFromDrawnSource(image, image.naturalWidth, image.naturalHeight);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A screenshot is shrunk so the proposal can carry it. */
async function readThemeImage(
  file: File,
): Promise<{ mediaType: string; dataBase64: string }> {
  try {
    return await readThemeImageViaBitmap(file);
  } catch {
    return readThemeImageViaHtmlImage(file);
  }
}

async function readFiles(files: File[]) {
  const images = await Promise.all(
    files
      .filter((file) => file instanceof File)
      .slice(0, THEME_IMAGE_COUNT)
      .map(readThemeImage),
  );
  return images.filter((image) => image.dataBase64);
}

function fileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const data = result.includes(',') ? result.split(',')[1] : result;
      if (!data) {
        reject(new Error('propose_failed'));
        return;
      }
      resolve(data);
    };
    reader.onerror = () => reject(new Error('propose_failed'));
    reader.readAsDataURL(file);
  });
}

function isThemePdf(file: File) {
  return (
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  );
}

function isThemeText(file: File) {
  return file.type.startsWith('text/') || /\.(txt|csv|md)$/i.test(file.name);
}

/** PDF and text brand guides go with the screenshots in the propose call. */
async function readThemeDocuments(files: File[]) {
  const documents: Array<{
    name: string;
    mediaType: string;
    dataBase64: string;
  }> = [];
  for (const file of files.slice(0, THEME_DOCUMENT_COUNT)) {
    if (file.size > THEME_DOCUMENT_MAX_BYTES) {
      throw new Error('propose_failed');
    }
    if (isThemePdf(file)) {
      documents.push({
        name: file.name,
        mediaType: 'application/pdf',
        dataBase64: await fileAsBase64(file),
      });
      continue;
    }
    if (isThemeText(file)) {
      documents.push({
        name: file.name,
        mediaType: file.type.startsWith('text/') ? file.type : 'text/plain',
        dataBase64: await fileAsBase64(file),
      });
    }
  }
  return documents;
}

export function SpaceThemeControl({
  spaceId,
  spaceSlug,
  savedTheme,
  energyEnabled,
  authToken,
}: SpaceThemeControlProps) {
  const t = useTranslations('SpaceTheme');
  const previewApi = useSpaceThemePreview();
  const setPreview = previewApi?.setPreview;
  const [choice, setChoice] = React.useState<SpaceThemeTemplate | null>(null);
  const [brandDraft, setBrandDraft] = React.useState<SpaceTheme | null>(
    savedTheme?.template === 'brand' ? savedTheme : null,
  );
  const [link, setLink] = React.useState('');
  const [note, setNote] = React.useState('');
  const [files, setFiles] = React.useState<File[]>([]);
  const [documents, setDocuments] = React.useState<File[]>([]);
  const [showVideo, setShowVideo] = React.useState(false);
  const [videoUrl, setVideoUrl] = React.useState('');
  const [busy, setBusy] = React.useState<'propose' | 'save' | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const proposalTicket = React.useRef(0);
  const saveTicket = React.useRef(0);
  const skipDraftWrite = React.useRef(true);

  const brandTheme =
    brandDraft ?? (savedTheme?.template === 'brand' ? savedTheme : null);

  React.useLayoutEffect(() => {
    skipDraftWrite.current = true;
    const draft = readSpaceThemeDraft(spaceSlug);
    setLink(draft.link);
    setNote(draft.note);
    setVideoUrl(draft.videoUrl);
    setShowVideo(draft.showVideo);
    setFiles(draft.files);
    setDocuments(draft.documents);
    setChoice(draft.choice);
    if (draft.brandDraft) setBrandDraft(draft.brandDraft);
    if (draft.choice) {
      const theme =
        draft.choice === 'energy'
          ? ENERGY_SPACE_THEME
          : draft.choice === 'hypha'
          ? null
          : draft.brandDraft ??
            (savedTheme?.template === 'brand' ? savedTheme : null);
      setPreview?.({
        slug: spaceSlug,
        paint: resolveSpaceThemePaint(theme, false),
      });
    }
  }, [spaceSlug, setPreview]);

  React.useEffect(() => {
    if (skipDraftWrite.current) {
      skipDraftWrite.current = false;
      return;
    }
    writeSpaceThemeDraft(spaceSlug, {
      link,
      note,
      videoUrl,
      showVideo,
      choice,
      brandDraft,
      files,
      documents,
    });
  }, [
    spaceSlug,
    link,
    note,
    videoUrl,
    showVideo,
    choice,
    brandDraft,
    files,
    documents,
  ]);

  React.useEffect(() => {
    return () => {
      proposalTicket.current += 1;
      saveTicket.current += 1;
      setPreview?.(null);
    };
  }, [setPreview]);

  // Fingerprint content, not array identity — a new File[] reference must not
  // cancel an in-flight propose after setBusy re-renders the picker.
  const referenceFingerprint = React.useMemo(
    () =>
      [
        link,
        note,
        showVideo ? videoUrl : '',
        files
          .map((file) => `${file.name}:${file.size}:${file.lastModified}`)
          .join('|'),
        documents
          .map((file) => `${file.name}:${file.size}:${file.lastModified}`)
          .join('|'),
      ].join('\n'),
    [link, note, showVideo, videoUrl, files, documents],
  );

  // Editing references invalidates a proposal only. A save keeps its own ticket.
  React.useEffect(() => {
    proposalTicket.current += 1;
    setBusy((current) => (current === 'propose' ? null : current));
  }, [referenceFingerprint]);

  const shown = choice ?? activeSpaceThemeChoice(savedTheme, energyEnabled);

  function proposalError(code: string | undefined) {
    if (code && code in PROPOSAL_ERRORS) {
      return t(PROPOSAL_ERRORS[code as keyof typeof PROPOSAL_ERRORS]);
    }
    return t('proposeError');
  }

  function previewChoice(next: SpaceThemeTemplate) {
    // A pending save must finish alone — clearing busy here allowed a second Apply.
    if (busy === 'save') return;
    proposalTicket.current += 1;
    setBusy(null);
    setChoice(next);
    setError(null);
    const theme =
      next === 'energy'
        ? ENERGY_SPACE_THEME
        : next === 'hypha'
        ? null
        : brandTheme;
    setPreview?.({
      slug: spaceSlug,
      paint: resolveSpaceThemePaint(theme, false),
    });
  }

  async function saveTheme(theme: SpaceTheme | null) {
    if (!authToken) return;
    proposalTicket.current += 1;
    saveTicket.current += 1;
    const ticket = saveTicket.current;
    setBusy('save');
    setError(null);
    try {
      const response = await fetch('/api/v1/spaces/configuration', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: spaceId, theme }),
      });
      if (!response.ok) {
        throw new Error(t('saveError'));
      }
      const saved = (await response.json()) as {
        slug?: string;
        theme?: SpaceTheme | null;
      };
      const expected =
        theme?.template === 'brand' ? fitBrandTheme(theme) : theme;
      if (!savedThemeMatches(saved.theme, expected)) {
        throw new Error(t('saveError'));
      }
      // Always refresh the shared cache — the write already landed even if this
      // panel unmounted or the member picked another template while saving.
      await mutate(spaceBySlugKey(saved.slug || spaceSlug));
      if (ticket !== saveTicket.current) return;
      setChoice(null);
      setPreview?.(null);
    } catch (cause) {
      if (ticket !== saveTicket.current) return;
      setError(cause instanceof Error ? cause.message : t('saveError'));
    } finally {
      if (ticket === saveTicket.current) setBusy(null);
    }
  }

  async function propose() {
    if (!authToken) return;
    const ticket = proposalTicket.current;
    setBusy('propose');
    setError(null);
    try {
      const images = await readFiles(files);
      const attachmentDocs = await readThemeDocuments(documents);
      if (ticket !== proposalTicket.current) return;
      const siteLink = link.trim();
      const videoLink = showVideo ? videoUrl.trim() : '';
      const composedNote = [note.trim(), videoLink ? `Video: ${videoLink}` : '']
        .filter(Boolean)
        .join('\n');
      if (composedNote.length > THEME_NOTE_MAX) {
        throw new Error('propose_failed');
      }
      const response = await fetch('/api/v1/spaces/theme', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          spaceId,
          // Website only — a video URL is a note hint, not a page to fetch.
          link: siteLink || undefined,
          note: composedNote || undefined,
          images,
          documents: attachmentDocs.length > 0 ? attachmentDocs : undefined,
        }),
      });
      const body = (await response.json().catch(() => null)) as {
        theme?: SpaceTheme;
        error?: string;
      } | null;
      if (ticket !== proposalTicket.current) return;
      if (!response.ok || !body?.theme) {
        throw new Error(body?.error || 'propose_failed');
      }
      setBrandDraft(body.theme);
      setChoice('brand');
      setPreview?.({
        slug: spaceSlug,
        paint: resolveSpaceThemePaint(body.theme, false),
      });
    } catch (cause) {
      if (ticket !== proposalTicket.current) return;
      setError(
        proposalError(cause instanceof Error ? cause.message : undefined),
      );
    } finally {
      if (ticket === proposalTicket.current) setBusy(null);
    }
  }

  const themeToSave =
    shown === 'energy'
      ? ENERGY_SPACE_THEME
      : shown === 'hypha'
      ? HYPHA_SAVED_THEME
      : brandTheme;

  function toggleVideo() {
    if (showVideo) setVideoUrl('');
    setShowVideo((current) => !current);
  }

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-semibold">{t('title')}</h2>
        <p className="mt-1 text-sm text-neutral-11">{t('lead')}</p>
      </div>
      <div className="grid gap-2">
        {CHOICES.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={shown === item}
            disabled={busy === 'save'}
            className="flex flex-col border border-border/70 px-3 py-2 text-left text-sm aria-pressed:border-foreground disabled:opacity-50"
            onClick={() => previewChoice(item)}
          >
            <span className="font-medium">{t(item)}</span>
            <span className="mt-0.5 block text-neutral-11">
              {t(`${item}Detail`)}
            </span>
          </button>
        ))}
      </div>
      {shown === 'brand' ? (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-sm">
            {t('linkLabel')}
            <input
              value={link}
              onChange={(event) => setLink(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.preventDefault();
              }}
              placeholder={t('linkPlaceholder')}
              className="h-10 border border-border/70 bg-transparent px-3"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t('noteLabel')}
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={t('notePlaceholder')}
              maxLength={THEME_NOTE_MAX}
              rows={3}
              className="h-[calc(3lh+1rem)] max-h-[calc(3lh+1rem)] resize-none overflow-y-auto overscroll-contain border border-border/70 bg-transparent px-3 py-2"
            />
          </label>
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-col gap-2">
              <p className="font-medium text-foreground">{t('screenshots')}</p>
              <div role="group" aria-label={t('screenshots')}>
                <SignalImagePicker
                  label={t('images')}
                  hint={t('imagesHint')}
                  accept={THEME_IMAGE_ACCEPT}
                  maxFiles={THEME_IMAGE_COUNT}
                  maxBytes={THEME_IMAGE_MAX_BYTES}
                  files={files}
                  kept={[]}
                  onFilesChange={setFiles}
                  onKeptChange={() => undefined}
                  onOversizedFiles={(tooLarge) => {
                    setError(tooLarge ? t('imagesTooLarge') : null);
                  }}
                  disabled={busy !== null}
                  beside={
                    <button
                      type="button"
                      aria-pressed={showVideo}
                      disabled={busy !== null}
                      onClick={toggleVideo}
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
                        {t('video')}
                      </span>
                    </button>
                  }
                />
              </div>
            </div>
            {showVideo ? (
              <label className="flex flex-col gap-1 text-sm">
                {t('videoLink')}
                <input
                  type="url"
                  value={videoUrl}
                  onChange={(event) => setVideoUrl(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.preventDefault();
                  }}
                  placeholder={t('linkPlaceholder')}
                  disabled={busy !== null}
                  className="h-10 border border-border/70 bg-transparent px-3"
                />
                <span className="text-neutral-11">{t('videoHint')}</span>
              </label>
            ) : null}
            <div className="flex flex-col gap-2">
              <p className="font-medium text-foreground">{t('attachments')}</p>
              <AddAttachment
                accept={THEME_DOCUMENT_ACCEPT}
                maxFiles={THEME_DOCUMENT_COUNT}
                maxBytes={THEME_DOCUMENT_MAX_BYTES}
                label={t('attachmentsHint')}
                value={documents}
                onChange={setDocuments}
                onOversizedFiles={(tooLarge) => {
                  setError(tooLarge ? t('attachmentsTooLarge') : null);
                }}
                disabled={busy === 'save'}
              />
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            className="self-start"
            disabled={!authToken || busy !== null}
            onClick={() => void propose()}
          >
            {busy === 'propose' ? t('proposing') : t('propose')}
          </Button>
        </div>
      ) : null}
      {shown === 'brand' && brandTheme?.note === 'adjusted' ? (
        <p className="text-sm text-neutral-11">{t('adjusted')}</p>
      ) : null}
      {choice ? (
        <p className="text-sm text-neutral-11">{t('previewing')}</p>
      ) : null}
      {error ? <p className="text-sm text-error-11">{error}</p> : null}
      <div className="flex gap-2">
        <Button
          type="button"
          disabled={!authToken || busy !== null || !themeToSave}
          onClick={() => void saveTheme(themeToSave)}
        >
          {busy === 'save' ? t('applying') : t('apply')}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!authToken || busy !== null}
          onClick={() => void saveTheme(null)}
        >
          {t('reset')}
        </Button>
      </div>
    </section>
  );
}
