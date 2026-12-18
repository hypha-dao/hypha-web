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
  const contentType =
    fileResponse.headers.get('content-type')?.split(';')[0]?.trim() ||
    'image/gif';
  if (!contentType.startsWith('image/')) {
    await fileResponse.body?.cancel().catch(() => undefined);
    return { ok: false, reason: 'invalid' };
  }
  const declaredLength = Number(fileResponse.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > GIPHY_MAX_GIF_BYTES) {
    await fileResponse.body?.cancel().catch(() => undefined);
    return { ok: false, reason: 'too_large' };
  }
  const bytes = await readBodyUpToLimit(fileResponse, GIPHY_MAX_GIF_BYTES);
  if (bytes === 'too_large') return { ok: false, reason: 'too_large' };
  if (bytes === 'upstream') return { ok: false, reason: 'upstream' };
  return { ok: true, bytes, contentType };
}

async function readBodyUpToLimit(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array | 'too_large' | 'upstream'> {
  if (!response.body) {
    try {
      const buffer = new Uint8Array(await response.arrayBuffer());
      return buffer.byteLength > maxBytes ? 'too_large' : buffer;
    } catch {
      return 'upstream';
    }
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return 'too_large';
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return 'upstream';
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
