import { clampGiphyQuery, listGiphyGifs } from '@hypha-platform/core/server';
import { NextResponse } from 'next/server';

import { authorizeGifRequest, gifError, giphyApiKey } from './giphy-guard';

export async function GET(request: Request) {
  const auth = await authorizeGifRequest(request);
  if (auth instanceof NextResponse) return auth;

  const apiKey = giphyApiKey();
  if (!apiKey) return gifError('gif_unconfigured', 503);

  const query = clampGiphyQuery(new URL(request.url).searchParams.get('q'));
  try {
    const gifs = await listGiphyGifs({ apiKey, query });
    return NextResponse.json({ gifs });
  } catch (error) {
    console.error('[chat-gifs] search failed', error);
    return gifError('gif_upstream', 502);
  }
}
