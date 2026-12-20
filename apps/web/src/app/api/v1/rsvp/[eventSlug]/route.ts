import { NextRequest } from 'next/server';
import { getPublicRsvpEvent } from '@hypha-platform/core/server';
import { rsvpDb, rsvpResponse } from '@web/lib/rsvp-http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ eventSlug: string }> };

/** The event and its questions, for anyone. Never the join link. */
export async function GET(_request: NextRequest, { params }: Params) {
  const { eventSlug } = await params;
  return rsvpResponse(() =>
    getPublicRsvpEvent({ eventSlug }, { db: rsvpDb() }),
  );
}
