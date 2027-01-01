import 'server-only';
import { headers } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@vercel/firewall';
import {
  rsvpWriteRateKey,
  type MyRsvp,
  type RsvpResult,
  type WriteRateLimiter,
} from '@hypha-platform/core/server';
import { signedInSub } from '@web/lib/rsvp-account';
import { sendRsvpEmailLater } from '@web/lib/rsvp-email';
import { PRIVATE_HEADERS, rsvpDb, rsvpResponse } from '@web/lib/rsvp-http';
import {
  createFirewallWriteRateLimiter,
  rsvpWriteWindows,
} from '@web/lib/write-rate-limit';

export type RsvpRouteContext = { params: Promise<{ eventSlug: string }> };

// Built on the first write, so the rule ids are read at run time.
let limiter: WriteRateLimiter | undefined;
const writeLimiter = () =>
  (limiter ??= createFirewallWriteRateLimiter(rsvpWriteWindows(process.env), {
    check: checkRateLimit,
    requestHeaders: headers,
    production: process.env.NODE_ENV === 'production',
  }));

export const refuseRsvp = (
  error: string,
  status: number,
  extra?: Record<string, string>,
) =>
  NextResponse.json(
    { error },
    { status, headers: { ...PRIVATE_HEADERS, ...extra } },
  );

/** The guest's own RSVP as the answer, and their email after it. */
export const answerRsvp = (
  request: NextRequest,
  guest: { eventSlug: string; sub: string },
  run: () => Promise<RsvpResult<MyRsvp>>,
) =>
  rsvpResponse(async () => {
    const result = await run();
    if (result.ok && result.value.registration)
      sendRsvpEmailLater(request, guest);
    return result;
  }, PRIVATE_HEADERS);

type Change = (
  request: { eventSlug: string; sub: string; body: unknown },
  config: { db: ReturnType<typeof rsvpDb> },
) => Promise<RsvpResult<MyRsvp>>;

/** A change to the RSVP of the token's account, within its write limit: one for all kinds of change. */
export async function writeRsvp(
  request: NextRequest,
  { params }: RsvpRouteContext,
  change: Change,
): Promise<NextResponse> {
  const sub = await signedInSub(request);
  if (!sub) return refuseRsvp('unauthorized', 401);

  const slot = await writeLimiter().take(rsvpWriteRateKey(sub));
  if (!slot.ok) {
    return refuseRsvp('rate_limited', 429, {
      'Retry-After': String(slot.retryAfterSeconds),
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return refuseRsvp('invalid_json', 400);
  }
  const { eventSlug } = await params;
  return answerRsvp(request, { eventSlug, sub }, () =>
    change({ eventSlug, sub, body }, { db: rsvpDb() }),
  );
}
