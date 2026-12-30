import { NextRequest, NextResponse } from 'next/server';
import { getRsvpCalendarFile } from '@hypha-platform/core/server';
import { PRIVATE_HEADERS, rsvpDb, rsvpFailure } from '@web/lib/rsvp-http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ eventSlug: string; token: string }> };

/**
 * One guest's calendar file. No sign-in: calendars and email apps open it without a session, so the
 * link itself is signed. People open it by hand, so an old one leads to the event page.
 */
export async function GET(request: NextRequest, { params }: Params) {
  const { eventSlug, token } = await params;
  try {
    const file = await getRsvpCalendarFile(
      { eventSlug, token },
      { db: rsvpDb() },
    );
    if (!file) {
      const page = new URL(
        `/events/${encodeURIComponent(eventSlug)}`,
        request.url,
      );
      return NextResponse.redirect(page, {
        status: 303,
        headers: PRIVATE_HEADERS,
      });
    }
    return new NextResponse(file, {
      headers: {
        ...PRIVATE_HEADERS,
        'Content-Type': 'text/calendar; charset=utf-8',
        // Inline: a phone then offers to add the event. Computers download it anyway.
        'Content-Disposition': `inline; filename="${eventSlug}.ics"`,
      },
    });
  } catch (error) {
    return rsvpFailure(error, PRIVATE_HEADERS);
  }
}
