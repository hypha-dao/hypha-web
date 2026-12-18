'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  Frown,
  Heart,
  Loader2,
  Search,
  Smile,
  ThumbsUp,
  TrendingUp,
  Trophy,
  Tv,
} from 'lucide-react';
import { useAuthentication } from '@hypha-platform/authentication';
import { cn } from '@hypha-platform/ui-utils';

type GifTile = {
  id: string;
  title: string;
  previewUrl: string;
  width: number;
  height: number;
};

type GifLoadState =
  | { status: 'loading' }
  | { status: 'ready'; gifs: GifTile[] }
  | { status: 'empty' }
  | { status: 'error'; code: 'unconfigured' | 'generic' }
  | { status: 'unauthenticated' };

const CATEGORIES = [
  {
    id: 'trending',
    query: '',
    icon: TrendingUp,
    labelKey: 'gifCategoryTrending',
  },
  { id: 'happy', query: 'happy', icon: Smile, labelKey: 'gifCategoryHappy' },
  { id: 'sad', query: 'sad', icon: Frown, labelKey: 'gifCategorySad' },
  { id: 'love', query: 'love', icon: Heart, labelKey: 'gifCategoryLove' },
  { id: 'yes', query: 'thumbs up', icon: ThumbsUp, labelKey: 'gifCategoryYes' },
  {
    id: 'sports',
    query: 'sports',
    icon: Trophy,
    labelKey: 'gifCategorySports',
  },
  { id: 'tv', query: 'tv', icon: Tv, labelKey: 'gifCategoryTv' },
] as const;

function isGiphyPreviewUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return host === 'giphy.com' || host.endsWith('.giphy.com');
  } catch {
    return false;
  }
}

function parseGifList(body: unknown): GifTile[] {
  if (!body || typeof body !== 'object') return [];
  const rows = (body as { gifs?: unknown }).gifs;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const gif = row as Record<string, unknown>;
    if (typeof gif.id !== 'string' || !/^[A-Za-z0-9]{1,32}$/.test(gif.id)) {
      return [];
    }
    if (
      typeof gif.previewUrl !== 'string' ||
      !isGiphyPreviewUrl(gif.previewUrl)
    ) {
      return [];
    }
    const width = typeof gif.width === 'number' ? gif.width : 200;
    const height = typeof gif.height === 'number' ? gif.height : 200;
    const title = typeof gif.title === 'string' ? gif.title : '';
    return [
      {
        id: gif.id,
        title,
        previewUrl: gif.previewUrl,
        width: width > 0 ? width : 200,
        height: height > 0 ? height : 200,
      },
    ];
  });
}

type HumanChatPanelGifBrowserProps = {
  onGifFile: (file: File) => void;
};

export function HumanChatPanelGifBrowser({
  onGifFile,
}: HumanChatPanelGifBrowserProps) {
  const t = useTranslations('HumanChatPanel');
  const { getAccessToken } = useAuthentication();
  const [categoryId, setCategoryId] =
    useState<(typeof CATEGORIES)[number]['id']>('trending');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [load, setLoad] = useState<GifLoadState>({ status: 'loading' });
  const [attachingId, setAttachingId] = useState<string | null>(null);
  const [attachError, setAttachError] = useState(false);
  const attachControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const handle = window.setTimeout(
      () => setDebouncedQuery(query.trim()),
      300,
    );
    return () => window.clearTimeout(handle);
  }, [query]);

  useEffect(() => {
    return () => {
      attachControllerRef.current?.abort();
      attachControllerRef.current = null;
    };
  }, []);

  const category =
    CATEGORIES.find((item) => item.id === categoryId) ?? CATEGORIES[0];
  const activeQuery = debouncedQuery || category.query;

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ status: 'loading' });
    setAttachError(false);

    const run = async () => {
      try {
        const token = await getAccessToken?.();
        if (!token) {
          if (!controller.signal.aborted)
            setLoad({ status: 'unauthenticated' });
          return;
        }
        const params = new URLSearchParams();
        if (activeQuery) params.set('q', activeQuery);
        const response = await fetch(`/api/v1/chat/gifs?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 503) {
          setLoad({ status: 'error', code: 'unconfigured' });
          return;
        }
        if (!response.ok) {
          setLoad({ status: 'error', code: 'generic' });
          return;
        }
        const gifs = parseGifList(await response.json());
        setLoad(
          gifs.length > 0 ? { status: 'ready', gifs } : { status: 'empty' },
        );
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === 'AbortError')
          return;
        setLoad({ status: 'error', code: 'generic' });
      }
    };

    void run();
    return () => controller.abort();
  }, [activeQuery, getAccessToken]);

  const attachGif = async (gif: GifTile) => {
    if (attachingId) return;
    attachControllerRef.current?.abort();
    const controller = new AbortController();
    attachControllerRef.current = controller;
    setAttachingId(gif.id);
    setAttachError(false);
    try {
      const token = await getAccessToken?.();
      if (!token) {
        if (!controller.signal.aborted) {
          setLoad({ status: 'unauthenticated' });
        }
        return;
      }
      const response = await fetch(
        `/api/v1/chat/gifs/${encodeURIComponent(gif.id)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        },
      );
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setAttachError(true);
        return;
      }
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const type = blob.type.startsWith('image/') ? blob.type : 'image/gif';
      const extension = type === 'image/webp' ? 'webp' : 'gif';
      onGifFile(new File([blob], `giphy-${gif.id}.${extension}`, { type }));
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setAttachError(true);
    } finally {
      if (attachControllerRef.current === controller) {
        attachControllerRef.current = null;
      }
      if (!controller.signal.aborted) {
        setAttachingId(null);
      }
    }
  };

  return (
    <div
      data-testid="chat-gif-picker"
      className="flex h-full min-h-0 flex-col bg-popover text-popover-foreground"
      onKeyDown={(event) => {
        if (event.key === 'Escape') return;
        event.stopPropagation();
      }}
    >
      <div
        className="flex items-stretch px-1 pt-1"
        role="toolbar"
        aria-label={t('gifCategories')}
      >
        {CATEGORIES.map((item) => {
          const Icon = item.icon;
          const selected = item.id === categoryId && !debouncedQuery;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={selected}
              aria-label={t(item.labelKey)}
              title={t(item.labelKey)}
              className={cn(
                'flex h-7 min-w-0 flex-1 items-center justify-center rounded-none text-muted-foreground',
                selected
                  ? 'text-foreground shadow-[inset_0_-2px_0_0] shadow-foreground'
                  : 'hover:bg-muted hover:text-foreground',
              )}
              onClick={() => {
                setCategoryId(item.id);
                setQuery('');
                setDebouncedQuery('');
              }}
            >
              <Icon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            </button>
          );
        })}
      </div>
      <label className="mx-1 mt-1 flex items-center gap-2 rounded-md border border-border px-2.5 py-1 focus-within:border-primary">
        <Search
          className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
          aria-hidden
        />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('gifSearchPlaceholder')}
          aria-label={t('gifSearchPlaceholder')}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
      </label>
      <div className="mt-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1">
        {load.status === 'loading' ? (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            <Loader2
              className="h-5 w-5 animate-spin"
              aria-label={t('gifLoading')}
            />
          </div>
        ) : null}
        {load.status === 'error' ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            {load.code === 'unconfigured'
              ? t('gifUnconfigured')
              : t('gifError')}
          </p>
        ) : null}
        {load.status === 'unauthenticated' ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            {t('gifError')}
          </p>
        ) : null}
        {load.status === 'empty' ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            {t('gifEmpty')}
          </p>
        ) : null}
        {load.status === 'ready' ? (
          <div className="columns-2 gap-0.5">
            {load.gifs.map((gif) => (
              <button
                key={gif.id}
                type="button"
                disabled={attachingId !== null}
                aria-label={gif.title || t('gifTab')}
                className="relative mb-0.5 block w-full break-inside-avoid overflow-hidden rounded-none bg-muted disabled:opacity-60"
                onClick={() => {
                  void attachGif(gif);
                }}
              >
                {/* GIPHY preview URLs are allowed by img-src (`https://*.giphy.com`). */}
                <img
                  src={gif.previewUrl}
                  alt=""
                  width={gif.width}
                  height={gif.height}
                  className="block h-auto w-full"
                />
                {attachingId === gif.id ? (
                  <span className="absolute inset-0 flex items-center justify-center bg-background/60">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        ) : null}
        {attachError ? (
          <p
            role="alert"
            className="px-1 pt-2 text-center text-xs text-destructive"
          >
            {t('gifAttachFailed')}
          </p>
        ) : null}
      </div>
    </div>
  );
}
