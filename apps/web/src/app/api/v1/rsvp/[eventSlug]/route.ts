import { NextRequest } from 'next/server';
import { getPublicRsvpEvent } from '@hypha-platform/core/server';
import { rsvpDb, rsvpResponse } from '@web/lib/rsvp-http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ eventSlug: string }> };

/**
 * The event and its questions, for anyone. Never the join link. `?lang=fr,pt` asks for
 * languages, best first; without a match the answer is in the form's default one.
 */
export async function GET(request: NextRequest, { params }: Params) {
  const { eventSlug } = await params;
  const langs = (request.nextUrl.searchParams.get('lang') ?? '')
    .split(',')
    .slice(0, 5);
  return rsvpResponse(() =>
    getPublicRsvpEvent({ eventSlug, langs }, { db: rsvpDb() }),
  );
}
