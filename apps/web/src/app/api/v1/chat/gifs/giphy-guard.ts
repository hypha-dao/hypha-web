import { verifyPrivyAuthToken } from '@hypha-platform/core/server';
import { NextResponse } from 'next/server';

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 40;

type RateLimitBucket = {
  count: number;
  windowStartedAt: number;
};

const rateLimitByUser = new Map<string, RateLimitBucket>();

function isRateLimited(userId: string): boolean {
  const now = Date.now();
  for (const [id, bucket] of rateLimitByUser) {
    if (now - bucket.windowStartedAt > RATE_LIMIT_WINDOW_MS) {
      rateLimitByUser.delete(id);
    }
  }
  const bucket = rateLimitByUser.get(userId);
  if (!bucket || now - bucket.windowStartedAt > RATE_LIMIT_WINDOW_MS) {
    rateLimitByUser.set(userId, { count: 1, windowStartedAt: now });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT_MAX_REQUESTS;
}

export function gifError(code: string, status: number) {
  return NextResponse.json({ error: { code } }, { status });
}

/** Signed-in caller, or an error response. Limits how fast one person can spend the GIPHY key. */
export async function authorizeGifRequest(
  request: Request,
): Promise<{ userId: string } | NextResponse> {
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ')
    ? header.slice('Bearer '.length).trim()
    : '';
  if (!token) return gifError('unauthorized', 401);
  const result = await verifyPrivyAuthToken(token);
  if (!result.ok) return gifError('unauthorized', 401);
  if (isRateLimited(result.userId)) return gifError('rate_limited', 429);
  return { userId: result.userId };
}

export function giphyApiKey(): string | null {
  const key = process.env.GIPHY_API_KEY?.trim();
  return key ? key : null;
}
