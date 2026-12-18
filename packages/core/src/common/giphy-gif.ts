/** GIPHY gif id. Alphanumeric only, so it cannot change the request path. */
const GIF_ID_RE = /^[A-Za-z0-9]{1,32}$/;

export const GIPHY_SEARCH_LIMIT = 24;
export const GIPHY_MAX_QUERY_LENGTH = 50;
export const GIPHY_MAX_GIF_BYTES = 8 * 1024 * 1024;

export type ChatGifPreview = {
  id: string;
  title: string;
  previewUrl: string;
  width: number;
  height: number;
};

type GiphyImageRendition = {
  url?: string;
  width?: string;
  height?: string;
};

export function giphyGifId(raw: string): string | null {
  return GIF_ID_RE.test(raw) ? raw : null;
}

export function clampGiphyQuery(raw: string | null | undefined): string {
  return (raw ?? '').trim().slice(0, GIPHY_MAX_QUERY_LENGTH);
}

/** True for https URLs on giphy.com or a subdomain. Rejects anything else. */
export function isGiphyCdnUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return host === 'giphy.com' || host.endsWith('.giphy.com');
  } catch {
    return false;
  }
}

function positiveDimension(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function pickPreview(
  images: Record<string, GiphyImageRendition | undefined>,
): { url: string; width: number; height: number } | null {
  const candidate =
    images.fixed_width_small ??
    images.fixed_width_downsampled ??
    images.preview_gif ??
    images.fixed_width;
  if (!candidate?.url || !isGiphyCdnUrl(candidate.url)) return null;
  return {
    url: candidate.url,
    width: positiveDimension(candidate.width, 200),
    height: positiveDimension(candidate.height, 200),
  };
}

/**
 * Prefer a chat-sized file. `downsized` can still be ~2MB and makes Matrix
 * upload feel stuck on “Sending…”.
 * Skip `downsized_small` — GIPHY documents that rendition as MP4-only.
 */
export function pickGiphyDownloadUrl(
  images: Record<string, GiphyImageRendition | undefined> | undefined,
): string | null {
  if (!images) return null;
  for (const candidate of [
    images.fixed_width,
    images.downsized,
    images.original,
  ]) {
    if (candidate?.url && isGiphyCdnUrl(candidate.url)) {
      return candidate.url;
    }
  }
  return null;
}

export function mapGiphyGif(raw: unknown): ChatGifPreview | null {
  if (!raw || typeof raw !== 'object') return null;
  const gif = raw as {
    id?: unknown;
    title?: unknown;
    images?: Record<string, GiphyImageRendition | undefined>;
  };
  if (typeof gif.id !== 'string' || !giphyGifId(gif.id)) return null;
  if (!gif.images) return null;
  const preview = pickPreview(gif.images);
  if (!preview) return null;
  return {
    id: gif.id,
    title: typeof gif.title === 'string' ? gif.title : '',
    previewUrl: preview.url,
    width: preview.width,
    height: preview.height,
  };
}

export function mapGiphyGifList(raw: unknown): ChatGifPreview[] {
  if (!raw || typeof raw !== 'object') return [];
  const data = (raw as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    const gif = mapGiphyGif(row);
    return gif ? [gif] : [];
  });
}
