import { NextRequest, NextResponse } from 'next/server';
import { getRsvpExport } from '@hypha-platform/core/server';
import { signedInSub } from '@web/lib/rsvp-account';
import {
  PRIVATE_HEADERS,
  rsvpDb,
  rsvpFailure,
  rsvpResponse,
} from '@web/lib/rsvp-http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ eventSlug: string }> };

/** Every RSVP of the event as a CSV file, for its organisers. */
export async function GET(request: NextRequest, { params }: Params) {
  const sub = await signedInSub(request);
  if (!sub) {
    return NextResponse.json(
      { error: 'unauthorized' },
      { status: 401, headers: PRIVATE_HEADERS },
    );
  }
  const { eventSlug } = await params;
  try {
    const result = await getRsvpExport({ eventSlug, sub }, { db: rsvpDb() });
    if (!result.ok) return rsvpResponse(async () => result, PRIVATE_HEADERS);
    const { csv, filename, personId, rows } = result.value;
    // Who took the guests' data, and when. Never the data.
    console.info('[rsvp] export', { event: eventSlug, personId, rows });
    return new NextResponse(csv, {
      headers: {
        ...PRIVATE_HEADERS,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    return rsvpFailure(error, PRIVATE_HEADERS);
  }
}
