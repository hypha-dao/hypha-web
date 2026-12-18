import { downloadGiphyGif, giphyGifId } from '@hypha-platform/core/server';
import { NextResponse } from 'next/server';

import { authorizeGifRequest, gifError, giphyApiKey } from '../giphy-guard';

const EXTENSION_BY_TYPE: Record<string, string> = {
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/png': 'png',
  'image/jpeg': 'jpg',
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await authorizeGifRequest(request);
  if (auth instanceof NextResponse) return auth;

  const { id: rawId } = await params;
  const id = giphyGifId(rawId);
  if (!id) return gifError('invalid_gif', 400);

  const apiKey = giphyApiKey();
  if (!apiKey) return gifError('gif_unconfigured', 503);

  try {
    const result = await downloadGiphyGif({ apiKey, id });
    if (!result.ok) {
      if (result.reason === 'not_found') return gifError('gif_not_found', 404);
      if (result.reason === 'too_large') return gifError('gif_too_large', 413);
      if (result.reason === 'invalid') return gifError('invalid_gif', 400);
      return gifError('gif_upstream', 502);
    }

    const extension = EXTENSION_BY_TYPE[result.contentType] ?? 'gif';
    return new NextResponse(Buffer.from(result.bytes), {
      status: 200,
      headers: {
        'content-type': result.contentType,
        'content-disposition': `inline; filename="giphy-${id}.${extension}"`,
        'cache-control': 'private, max-age=3600',
      },
    });
  } catch (error) {
    console.error('[chat-gifs] download failed', error);
    return gifError('gif_upstream', 502);
  }
}
