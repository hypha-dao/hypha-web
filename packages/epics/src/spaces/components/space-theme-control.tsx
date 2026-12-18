'use client';

import {
  ENERGY_SPACE_THEME,
  HYPHA_SAVED_THEME,
  activeSpaceThemeChoice,
  resolveSpaceThemePaint,
  type SpaceTheme,
  type SpaceThemeTemplate,
} from '@hypha-platform/core/space/theme';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { Camera, Video } from 'lucide-react';
import { useTranslations } from 'next-intl';
import * as React from 'react';
import { mutate } from 'swr';
import { useSpaceThemePreview } from './space-theme-preview';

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
  video_unread: 'videoUnread',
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
    (saved.ink ?? '') === (wanted.ink ?? '')
  );
}

const THEME_IMAGE_LIMIT = 500_000;

function canvasJpeg(
  image: HTMLImageElement,
  maxEdge: number,
  quality: number,
): string {
  const longest = Math.max(image.width, image.height);
  const scale = longest > 0 ? Math.min(1, maxEdge / longest) : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  if (!context) return '';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '';
}

/** One still from a video, so it can sit with the screenshots. */
async function frameFromVideo(file: File): Promise<File> {
  // Copy into a fresh blob so the player never takes the file input URL.
  const bytes = await file.arrayBuffer();
  const blob = new Blob([bytes], {
    type: file.type.startsWith('video/') ? file.type : 'video/mp4',
  });
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<File>((resolve, reject) => {
      const video = document.createElement('video');
      let settled = false;
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      const fail = () => {
        if (settled) return;
        settled = true;
        reject(new Error('video_unread'));
      };
      const paint = () => {
        if (settled) return;
        const width = video.videoWidth;
        const height = video.videoHeight;
        if (!width || !height) {
          fail();
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) {
          fail();
          return;
        }
        settled = true;
        context.drawImage(video, 0, 0);
        canvas.toBlob(
          (frame) => {
            if (!frame) {
              reject(new Error('video_unread'));
              return;
            }
            const name = file.name.replace(/\.[^.]+$/, '') || 'video';
            resolve(new File([frame], `${name}.jpg`, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          0.85,
        );
      };
      video.onerror = fail;
      video.onloadeddata = () => {
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        const at = duration > 0.2 ? Math.min(0.5, duration / 2) : 0;
        if (at === 0) {
          paint();
          return;
        }
        video.currentTime = at;
      };
      video.onseeked = paint;
      video.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A screenshot is shrunk so the proposal can carry it. */
function readThemeImage(
  file: File,
): Promise<{ mediaType: string; dataBase64: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      let data = canvasJpeg(image, 1400, 0.72);
      if (data.length > THEME_IMAGE_LIMIT) data = canvasJpeg(image, 960, 0.6);
      if (data.length > THEME_IMAGE_LIMIT) data = canvasJpeg(image, 720, 0.5);
      URL.revokeObjectURL(url);
      if (!data || data.length > THEME_IMAGE_LIMIT) {
        reject(new Error('propose_failed'));
        return;
      }
      resolve({ mediaType: 'image/jpeg', dataBase64: data });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('propose_failed'));
    };
    image.src = url;
  });
}

async function readFiles(files: File[]) {
  const images = await Promise.all(files.slice(0, 4).map(readThemeImage));
  return images.filter((image) => image.dataBase64);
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
  const [videoFrame, setVideoFrame] = React.useState<File | null>(null);
  const [videoName, setVideoName] = React.useState<string | null>(null);
  const screenshotInput = React.useRef<HTMLInputElement>(null);
  const videoInput = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState<'propose' | 'save' | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const proposalTicket = React.useRef(0);

  const brandTheme =
    brandDraft ?? (savedTheme?.template === 'brand' ? savedTheme : null);

  React.useEffect(() => {
    return () => {
      proposalTicket.current += 1;
      setPreview?.(null);
    };
  }, [setPreview]);

  const shown = choice ?? activeSpaceThemeChoice(savedTheme, energyEnabled);

  function proposalError(code: string | undefined) {
    if (code && code in PROPOSAL_ERRORS) {
      return t(PROPOSAL_ERRORS[code as keyof typeof PROPOSAL_ERRORS]);
    }
    return t('proposeError');
  }

  function previewChoice(next: SpaceThemeTemplate) {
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
    const ticket = proposalTicket.current;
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
      if (ticket !== proposalTicket.current) return;
      if (!savedThemeMatches(saved.theme, theme)) {
        throw new Error(t('saveError'));
      }
      await mutate(`/api/v1/spaces/${saved.slug || spaceSlug}`);
      if (ticket !== proposalTicket.current) return;
      setChoice(null);
      setPreview?.(null);
    } catch (cause) {
      if (ticket !== proposalTicket.current) return;
      setError(cause instanceof Error ? cause.message : t('saveError'));
    } finally {
      if (ticket === proposalTicket.current) setBusy(null);
    }
  }

  async function propose() {
    if (!authToken) return;
    const ticket = proposalTicket.current;
    setBusy('propose');
    setError(null);
    try {
      const images = await readFiles(
        videoFrame ? [...files.slice(0, 3), videoFrame] : files,
      );
      const response = await fetch('/api/v1/spaces/theme', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          spaceId,
          link: link.trim() || undefined,
          note: note.trim() || undefined,
          images,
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

  function chooseScreenshots(event: React.ChangeEvent<HTMLInputElement>) {
    const next = Array.from(event.target.files ?? []).slice(0, 4);
    if (next.length > 0) setFiles(next);
    event.target.value = '';
  }

  async function chooseVideo(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const frame = await frameFromVideo(file);
      setVideoFrame(frame);
      setVideoName(file.name);
      setError(null);
    } catch (cause) {
      setError(
        proposalError(cause instanceof Error ? cause.message : undefined),
      );
    }
  }

  const mediaButton =
    'flex flex-col items-center justify-center gap-2 border px-2';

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
            className="border border-border/70 px-3 py-2 text-left text-sm aria-pressed:border-foreground"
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
              maxLength={1000}
              rows={3}
              className="border border-border/70 bg-transparent px-3 py-2"
            />
          </label>
          <div className="flex flex-col gap-2 text-sm">
            <input
              ref={screenshotInput}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/*"
              multiple
              className="sr-only"
              onChange={chooseScreenshots}
            />
            <input
              ref={videoInput}
              type="file"
              accept="video/*"
              className="sr-only"
              onChange={(event) => void chooseVideo(event)}
            />
            <div
              className="flex gap-2"
              role="group"
              aria-label={t('screenshots')}
            >
              <button
                type="button"
                aria-pressed={files.length > 0}
                disabled={busy !== null}
                onClick={() => screenshotInput.current?.click()}
                style={{ width: 112, height: 112 }}
                className={cn(
                  mediaButton,
                  files.length > 0
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border bg-background text-foreground hover:bg-neutral-2',
                )}
              >
                <Camera className="size-5" strokeWidth={1.5} aria-hidden />
                <span className="text-center text-1 leading-tight">
                  {t('images')}
                </span>
              </button>
              <button
                type="button"
                aria-pressed={videoFrame !== null}
                disabled={busy !== null}
                onClick={() => videoInput.current?.click()}
                style={{ width: 112, height: 112 }}
                className={cn(
                  mediaButton,
                  videoFrame
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border bg-background text-foreground hover:bg-neutral-2',
                )}
              >
                <Video className="size-5" strokeWidth={1.5} aria-hidden />
                <span className="text-center text-1 leading-tight">
                  {t('video')}
                </span>
              </button>
            </div>
            {files.length > 0 || videoName ? (
              <ul className="text-neutral-11">
                {files.map((file, index) => (
                  <li key={`${file.name}-${index}`}>{file.name}</li>
                ))}
                {videoName ? <li>{videoName}</li> : null}
              </ul>
            ) : null}
          </div>
          <Button
            type="button"
            variant="outline"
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
