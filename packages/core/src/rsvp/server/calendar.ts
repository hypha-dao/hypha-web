import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
  RsvpEvent,
  RsvpRegistration,
} from '@hypha-platform/storage-postgres';
import {
  googleCalendarUrl,
  icsFile,
  type CalendarEntry,
} from '../../common/calendar-entry';
import { getAbsoluteAppUrl } from '../../common/server/get-app-url';
import { deriveInternalKey } from '../../common/server/internal-key';
import { localiseRsvpForm, pickRsvpLang, type RsvpForm } from '../form';
import type { RsvpCalendar } from '../types';

/** The link to join, for a guest who comes live. A recording-only guest gets it once they switch. */
export const joinUrlFor = (
  event: Pick<RsvpEvent, 'joinUrl'>,
  { attendance }: Pick<RsvpRegistration, 'attendance'>,
): string | null => (attendance === 'recording' ? null : event.joinUrl);

/**
 * An HMAC, not a JWT: the link only has to name one RSVP, and the event's own end time is its
 * expiry. The key still comes from `INTERNAL_JWT_SECRET`, on purpose: see `deriveInternalKey`.
 */
const signatureOf = (registrationId: string) =>
  createHmac('sha256', deriveInternalKey('hypha:rsvp-calendar'))
    .update(registrationId)
    .digest();

/** Opens the calendar file of one RSVP without signing in, and nothing else. */
const calendarToken = (registrationId: string) =>
  `${registrationId}.${signatureOf(registrationId).toString('base64url')}`;

/** The RSVP a token was made for. Null when it was not made here. */
export function registrationIdOf(token: string): string | null {
  const [id, signature, ...rest] = token.split('.');
  if (!id || !signature || rest.length > 0) return null;
  const sent = Buffer.from(signature, 'base64url');
  const expected = signatureOf(id);
  return sent.length === expected.length && timingSafeEqual(sent, expected)
    ? id
    : null;
}

const hasEnded = (event: RsvpEvent, now: Date) =>
  event.endsAt.getTime() <= now.getTime();

/** Without a site language: the app then takes the one the guest uses. */
export const rsvpPageUrl = (event: Pick<RsvpEvent, 'slug'>, lang: string) =>
  getAbsoluteAppUrl(`/events/${event.slug}?${new URLSearchParams({ lang })}`);

/** In the guest's language. Never their name or email: the file can be passed on. */
function calendarEntry(
  event: RsvpEvent,
  form: RsvpForm,
  registration: RsvpRegistration,
): CalendarEntry {
  const lang = pickRsvpLang(form, [registration.lang]);
  const page = rsvpPageUrl(event, lang);
  return {
    uid: `rsvp-${event.slug}@hypha.earth`,
    title: localiseRsvpForm(form, lang).title,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    location: joinUrlFor(event, registration),
    description: page,
    url: page,
  };
}

/** Null once the event has ended. */
export function rsvpCalendar(
  event: RsvpEvent,
  form: RsvpForm,
  registration: RsvpRegistration,
  now: Date,
): RsvpCalendar | null {
  if (hasEnded(event, now)) return null;
  const token = calendarToken(registration.id);
  return {
    googleUrl: googleCalendarUrl(calendarEntry(event, form, registration)),
    icsPath: `/api/v1/rsvp/${event.slug}/calendar/${token}`,
  };
}

/** The same entry as a file. Null once the event has ended. */
export const rsvpCalendarFile = (
  event: RsvpEvent,
  form: RsvpForm,
  registration: RsvpRegistration,
  now: Date,
): string | null =>
  hasEnded(event, now)
    ? null
    : icsFile(calendarEntry(event, form, registration), now);
