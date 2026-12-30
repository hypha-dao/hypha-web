import { RSVP_TIME_ZONE_HEADER } from '@hypha-platform/core/rsvp';

/** The time zone of the guest's browser, for this request's email only: it is not stored. */
export function guestTimeZone(headers: Headers): string | null {
  const zone = headers.get(RSVP_TIME_ZONE_HEADER);
  if (!zone) return null;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
}

/**
 * `EVENTS_EMAIL_FROM`: `events@example.org` or `Hypha Events <events@example.org>`. The address must
 * first be a sender at the email provider. Unset: the provider's own sender.
 */
export function eventsSender(): { address: string; name?: string } | undefined {
  const value = process.env.EVENTS_EMAIL_FROM?.trim();
  if (!value) return undefined;
  const [, name, bracketed] = /^([^<>]*)<([^<>]+)>$/.exec(value) ?? [];
  const address = (bracketed ?? value).trim();
  if (!/^[^\s@<>]+@[^\s@<>]+$/.test(address)) {
    console.error('EVENTS_EMAIL_FROM is not an email address: not used');
    return undefined;
  }
  return name?.trim() ? { address, name: name.trim() } : { address };
}
