import 'server-only';
import { after } from 'next/server';
import {
  getAppBaseUrl,
  sendDueRsvpEmail,
  type RsvpEmail,
} from '@hypha-platform/core/server';
import { sendEmail } from '@hypha-platform/notifications/server';
import { rsvpDb } from '../rsvp-http';
import { renderRsvpEmail } from './render';
import { eventsSender, guestTimeZone } from './settings';

/**
 * Once the guest has their answer, send the email they should have had by now, if any. Called only
 * by the event page's own RSVP requests, so a failed email is tried again when they come back.
 */
export function sendRsvpEmailLater(
  request: Request,
  guest: { eventSlug: string; sub: string },
): void {
  const timeZone = guestTimeZone(request.headers);
  const send = async (email: RsvpEmail) => {
    await sendEmail({
      ...(await renderRsvpEmail(email, timeZone, getAppBaseUrl())),
      from: eventsSender(),
      to: email.to,
      // The guest asked for this email, and its links are for them only.
      trackClicks: false,
      includeUnsubscribed: true,
      idempotencyKey: email.idempotencyKey,
    });
  };
  after(() => sendDueRsvpEmail(guest, send, { db: rsvpDb() }));
}
