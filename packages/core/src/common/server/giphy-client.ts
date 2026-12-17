import 'server-only';

import {
  GIPHY_MAX_GIF_BYTES,
  GIPHY_SEARCH_LIMIT,
  type ChatGifPreview,
  giphyGifId,
  mapGiphyGifList,
  pickGiphyDownloadUrl,
} from '../giphy-gif';

const GIPHY_API_BASE = 'https://api.giphy.com/v1/gifs';

export type GiphyDownloadResult =
  | { ok: true; bytes: Uint8Array; contentType: string }
  | { ok: false; reason: 'invalid' | 'not_found' | 'too_large' | 'upstream' };

type GiphyImageRendition = {
  url?: string;
  width?: string;
  height?: string;
};

export async function listGiphyGifs(options: {
  apiKey: string;
  query: string;
  limit?: number;
  fetchImpl?: typeof fetch;
}): Promise<ChatGifPreview[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const limit = options.limit ?? GIPHY_SEARCH_LIMIT;
  const params = new URLSearchParams({
    api_key: options.apiKey,
    limit: String(limit),
    rating: 'pg-13',
  });
  const path = options.query ? 'search' : 'trending';
  if (options.query) params.set('q', options.query);
  const response = await fetchImpl(`${GIPHY_API_BASE}/${path}?${params}`);
  if (!response.ok) {
    throw new Error(`GIPHY search failed (${response.status})`);
  }
  return mapGiphyGifList(await response.json());
}

export async function downloadGiphyGif(options: {
  apiKey: string;
  id: string;
  fetchImpl?: typeof fetch;
}): Promise<GiphyDownloadResult> {
  if (!giphyGifId(options.id)) return { ok: false, reason: 'invalid' };
  const fetchImpl = options.fetchImpl ?? fetch;
  const metaParams = new URLSearchParams({ api_key: options.apiKey });
  const metaResponse = await fetchImpl(
    `${GIPHY_API_BASE}/${options.id}?${metaParams}`,
  );
  if (metaResponse.status === 404) return { ok: false, reason: 'not_found' };
  if (!metaResponse.ok) return { ok: false, reason: 'upstream' };

  const meta = (await metaResponse.json()) as {
    data?: { images?: Record<string, GiphyImageRendition | undefined> };
  };
  const downloadUrl = pickGiphyDownloadUrl(meta.data?.images);
  if (!downloadUrl) return { ok: false, reason: 'not_found' };

  const fileResponse = await fetchImpl(downloadUrl);
  if (!fileResponse.ok) return { ok: false, reason: 'upstream' };
  const declaredLength = Number(fileResponse.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > GIPHY_MAX_GIF_BYTES) {
    return { ok: false, reason: 'too_large' };
  }
  const bytes = new Uint8Array(await fileResponse.arrayBuffer());
  if (bytes.byteLength > GIPHY_MAX_GIF_BYTES) {
    return { ok: false, reason: 'too_large' };
  }
  const contentType =
    fileResponse.headers.get('content-type')?.split(';')[0]?.trim() ||
    'image/gif';
  if (!contentType.startsWith('image/')) {
    return { ok: false, reason: 'invalid' };
  }
  return { ok: true, bytes, contentType };
}
