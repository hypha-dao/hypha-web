import { headers } from 'next/headers';
import type { NextRequest } from 'next/server';
import { checkRateLimit } from '@vercel/firewall';
import {
  setMyRsvpEmail,
  type WriteRateLimiter,
} from '@hypha-platform/core/server';
import { sendRsvpEmailLink } from '@web/lib/rsvp-email';
import { writeRsvp, type RsvpRouteContext } from '@web/lib/rsvp-write';
import {
  createFirewallWriteRateLimiter,
  rsvpEmailLinkWindows,
} from '@web/lib/write-rate-limit';

export const dynamic = 'force-dynamic';

// Built on the first link, so the rule ids are read at run time.
let limiter: WriteRateLimiter | undefined;
const linkLimiter = () =>
  (limiter ??= createFirewallWriteRateLimiter(
    rsvpEmailLinkWindows(process.env),
    {
      check: checkRateLimit,
      requestHeaders: headers,
      production: process.env.NODE_ENV === 'production',
    },
  ));

/**
 * Where the event emails of my RSVP go: `{ use: 'account' }`, or `{ email }`, which sends a
 * link to that address and counts once it is used.
 */
export const POST = (request: NextRequest, context: RsvpRouteContext) =>
  writeRsvp(request, context, (guest, { db }) =>
    setMyRsvpEmail(
      guest,
      {
        takeSlot: async (key) => (await linkLimiter().take(key)).ok,
        send: (link) => sendRsvpEmailLink(guest.eventSlug, link),
      },
      { db },
    ),
  );
