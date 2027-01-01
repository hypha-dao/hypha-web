import { NextResponse, type NextRequest } from 'next/server';
import { openRsvpEmailLink } from '@hypha-platform/core/server';
import { sendRsvpEmailLater } from '@web/lib/rsvp-email';
import { PRIVATE_HEADERS, rsvpDb, rsvpFailure } from '@web/lib/rsvp-http';

export const dynamic = 'force-dynamic';

const answer = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: PRIVATE_HEADERS });

/**
 * The page behind the link in the confirmation email. No sign-in: the token is the proof. `{ token }`
 * only says what it is for; `{ token, confirm: true }` saves the address, and the event email follows.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const { token, lang, confirm } = (body ?? {}) as Record<string, unknown>;
  if (typeof token !== 'string' || !token || token.length > 4000)
    return answer({ ok: false, reason: 'invalid' }, 400);
  try {
    const result = await openRsvpEmailLink(
      {
        token,
        lang: typeof lang === 'string' ? lang : '',
        confirm: confirm === true,
      },
      { db: rsvpDb() },
    );
    if (!result.ok) return answer(result, 400);
    const { guest, ...shown } = result;
    if (confirm === true) sendRsvpEmailLater(request, guest);
    return answer({ ...shown, eventSlug: guest.eventSlug });
  } catch (error) {
    return rsvpFailure(error, PRIVATE_HEADERS);
  }
}
