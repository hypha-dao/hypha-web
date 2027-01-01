import 'server-only';
import { after } from 'next/server';
import {
  getAbsoluteAppUrl,
  getAppBaseUrl,
  sendDueRsvpEmail,
  type RsvpEmail,
  type RsvpEmailLink,
} from '@hypha-platform/core/server';
import { sendEmail } from '@hypha-platform/notifications/server';
import { rsvpDb } from '../rsvp-http';
import { siteLocale, renderRsvpEmail, renderRsvpEmailLink } from './render';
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

/**
 * The link that proves an address, now: the guest is told when it could not be sent. Without an
 * email provider outside production, the link is logged, to try the flow on a local app.
 */
export async function sendRsvpEmailLink(
  eventSlug: string,
  { to, token, title, lang }: RsvpEmailLink,
): Promise<void> {
  const query = new URLSearchParams({ event: eventSlug, token });
  const url = getAbsoluteAppUrl(
    `/${siteLocale(lang)}/verify/event-email?${query}`,
  );
  if (
    process.env.NODE_ENV === 'development' &&
    !process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID?.trim()
  ) {
    console.log('[rsvp] no email provider: open the link by hand', url);
    return;
  }
  await sendEmail({
    ...(await renderRsvpEmailLink({ title, lang, url }, getAppBaseUrl())),
    from: eventsSender(),
    to,
    trackClicks: false,
    includeUnsubscribed: true,
  });
}
