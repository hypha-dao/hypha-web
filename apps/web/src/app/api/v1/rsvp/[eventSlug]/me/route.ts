import type { NextRequest } from 'next/server';
import {
  getMyRsvp,
  joinMyRsvpLive,
  saveMyRsvp,
} from '@hypha-platform/core/server';
import { signedInSub } from '@web/lib/rsvp-account';
import { rsvpDb } from '@web/lib/rsvp-http';
import {
  answerRsvp,
  refuseRsvp,
  writeRsvp,
  type RsvpRouteContext,
} from '@web/lib/rsvp-write';

export const dynamic = 'force-dynamic';

/** My RSVP for this event, with the join link once I have one. */
export async function GET(request: NextRequest, { params }: RsvpRouteContext) {
  const sub = await signedInSub(request);
  if (!sub) return refuseRsvp('unauthorized', 401);
  const { eventSlug } = await params;
  return answerRsvp(request, { eventSlug, sub }, () =>
    getMyRsvp({ eventSlug, sub }, { db: rsvpDb() }),
  );
}

/** Save or change my RSVP. The body replaces the previous answers. */
export const PUT = (request: NextRequest, context: RsvpRouteContext) =>
  writeRsvp(request, context, saveMyRsvp);

/** `{ attendance: 'both' }`: also join live, with everything else as it is saved. */
export const PATCH = (request: NextRequest, context: RsvpRouteContext) =>
  writeRsvp(request, context, joinMyRsvpLive);
