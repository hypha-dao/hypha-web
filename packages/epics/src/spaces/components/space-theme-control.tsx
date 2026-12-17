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

async function readFiles(files: File[]) {
  const images = await Promise.all(
    files.slice(0, 4).map(
      (file) =>
        new Promise<{ mediaType: string; dataBase64: string }>(
          (resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () =>
              reject(new Error('Could not read that image.'));
            reader.onload = () => {
              const value =
                typeof reader.result === 'string' ? reader.result : '';
              const dataBase64 = value.split(',')[1] ?? '';
              resolve({ mediaType: file.type || 'image/png', dataBase64 });
            };
            reader.readAsDataURL(file);
          },
        ),
    ),
  );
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
  const [draft, setDraft] = React.useState<SpaceTheme | null>(null);
  const [link, setLink] = React.useState('');
  const [note, setNote] = React.useState('');
  const [files, setFiles] = React.useState<File[]>([]);
  const [busy, setBusy] = React.useState<'propose' | 'save' | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    return () => setPreview?.(null);
  }, [setPreview]);

  const shown = choice ?? activeSpaceThemeChoice(savedTheme, energyEnabled);

  function previewChoice(next: SpaceThemeTemplate, theme: SpaceTheme | null) {
    setChoice(next);
    setDraft(theme);
    setError(null);
    if (next === 'hypha') {
      setPreview?.({ slug: spaceSlug, paint: null });
      return;
    }
    setPreview?.({
      slug: spaceSlug,
      paint: resolveSpaceThemePaint(theme, false),
    });
  }

  async function saveTheme(theme: SpaceTheme | null) {
    if (!authToken) return;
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
      const saved = (await response.json()) as { slug?: string };
      await mutate(`/api/v1/spaces/${saved.slug || spaceSlug}`);
      setChoice(null);
      setDraft(null);
      setPreview?.(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('saveError'));
    } finally {
      setBusy(null);
    }
  }

  async function propose() {
    if (!authToken) return;
    setBusy('propose');
    setError(null);
    try {
      const images = await readFiles(files);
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
      if (!response.ok || !body?.theme) {
        throw new Error(body?.error || t('proposeError'));
      }
      previewChoice('brand', body.theme);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('proposeError'));
    } finally {
      setBusy(null);
    }
  }

  const themeToSave =
    draft ??
    (shown === 'energy'
      ? ENERGY_SPACE_THEME
      : shown === 'hypha'
      ? HYPHA_SAVED_THEME
      : null);

  return (
    <section className="mb-6 flex flex-col gap-3 border border-border/70 p-3">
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
            onClick={() =>
              previewChoice(
                item,
                item === 'energy'
                  ? ENERGY_SPACE_THEME
                  : item === 'hypha'
                  ? HYPHA_SAVED_THEME
                  : draft?.template === 'brand'
                  ? draft
                  : null,
              )
            }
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
          <label className="flex flex-col gap-1 text-sm">
            {t('screenshots')}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              onChange={(event) =>
                setFiles(Array.from(event.target.files ?? []).slice(0, 4))
              }
            />
          </label>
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
      {draft?.note ? (
        <p className="text-sm text-neutral-11">{draft.note}</p>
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
