import { headers } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@vercel/firewall';
import {
  getMyRsvp,
  joinMyRsvpLive,
  rsvpWriteRateKey,
  saveMyRsvp,
  verifyPrivyAuthToken,
  type WriteRateLimiter,
} from '@hypha-platform/core/server';
import { extractBearerToken } from '@web/lib/bank-customers/authenticate-bank-customer-request';
import { sendRsvpEmailLater } from '@web/lib/rsvp-email';
import { PRIVATE_HEADERS, rsvpDb, rsvpResponse } from '@web/lib/rsvp-http';
import {
  createFirewallWriteRateLimiter,
  rsvpWriteWindows,
} from '@web/lib/write-rate-limit';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ eventSlug: string }> };

// Built on the first write, so the rule ids are read at run time.
let limiter: WriteRateLimiter | undefined;
const writeLimiter = () =>
  (limiter ??= createFirewallWriteRateLimiter(rsvpWriteWindows(process.env), {
    check: checkRateLimit,
    requestHeaders: headers,
    production: process.env.NODE_ENV === 'production',
  }));

const refuse = (
  error: string,
  status: number,
  extra?: Record<string, string>,
) =>
  NextResponse.json(
    { error },
    { status, headers: { ...PRIVATE_HEADERS, ...extra } },
  );

/** The Privy account id. A Hypha profile is not needed: a guest may not have one yet. */
async function signedInSub(request: NextRequest): Promise<string | null> {
  const token = extractBearerToken(request);
  if (!token) return null;
  const verified = await verifyPrivyAuthToken(token);
  return verified.ok ? verified.userId : null;
}

/** The guest's own RSVP as the answer, and their email after it. */
const answer = (
  request: NextRequest,
  guest: { eventSlug: string; sub: string },
  run: () => ReturnType<typeof saveMyRsvp>,
) =>
  rsvpResponse(async () => {
    const result = await run();
    if (result.ok && result.value.registration)
      sendRsvpEmailLater(request, guest);
    return result;
  }, PRIVATE_HEADERS);

/** My RSVP for this event, with the join link once I have one. */
export async function GET(request: NextRequest, { params }: Params) {
  const sub = await signedInSub(request);
  if (!sub) return refuse('unauthorized', 401);
  const { eventSlug } = await params;
  return answer(request, { eventSlug, sub }, () =>
    getMyRsvp({ eventSlug, sub }, { db: rsvpDb() }),
  );
}

type Change = (
  request: { eventSlug: string; sub: string; body: unknown },
  config: { db: ReturnType<typeof rsvpDb> },
) => ReturnType<typeof saveMyRsvp>;

/** A change to the RSVP of the token's account, within its write limit. */
async function write(
  request: NextRequest,
  { params }: Params,
  change: Change,
): Promise<NextResponse> {
  const sub = await signedInSub(request);
  if (!sub) return refuse('unauthorized', 401);

  const slot = await writeLimiter().take(rsvpWriteRateKey(sub));
  if (!slot.ok) {
    return refuse('rate_limited', 429, {
      'Retry-After': String(slot.retryAfterSeconds),
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return refuse('invalid_json', 400);
  }
  const { eventSlug } = await params;
  return answer(request, { eventSlug, sub }, () =>
    change({ eventSlug, sub, body }, { db: rsvpDb() }),
  );
}

/** Save or change my RSVP. The body replaces the previous answers. */
export const PUT = (request: NextRequest, context: Params) =>
  write(request, context, saveMyRsvp);

/** `{ attendance: 'both' }`: also join live, with everything else as it is saved. */
export const PATCH = (request: NextRequest, context: Params) =>
  write(request, context, joinMyRsvpLive);
