import type {
  RsvpEvent,
  RsvpRegistration,
} from '@hypha-platform/storage-postgres';
import { getAbsoluteAppUrl } from '../../common/server/get-app-url';
import type { DbConfig } from '../../common/server/types';
import { localiseRsvpForm, pickRsvpLang } from '../form';
import type { RsvpAttendanceOption, RsvpCalendar } from '../types';
import { joinUrlFor, rsvpPageUrl } from './calendar';
import { claimRsvpEmail, releaseRsvpEmail } from './mutations';
import { findRsvpRegistration } from './queries';
import { calendarFor, eventState, findVisibleEvent, formOf } from './rsvp';

/** `join_link` is for a guest who comes live and whose confirmation did not have the link. */
export type RsvpEmailKind = 'confirmation' | 'join_link';

/** What an email to a guest says. The caller writes it, in `lang`, and sends it. */
export type RsvpEmail = {
  kind: RsvpEmailKind;
  to: string;
  lang: string;
  firstName: string;
  attendance: RsvpAttendanceOption;
  title: string;
  startsAt: Date;
  timeZone: string;
  /** Null for the recording only, or while the event has no link. */
  joinUrl: string | null;
  pageUrl: string;
  /** Both links absolute. */
  calendar: { googleUrl: string; icsUrl: string } | null;
  /** The same for every attempt at the same email. */
  idempotencyKey: string;
};

/** The email this guest should have had by now, as the event and the RSVP are. */
function dueEmail(
  event: RsvpEvent,
  registration: RsvpRegistration,
): RsvpEmailKind | null {
  if (!registration.email) return null;
  if (!registration.confirmationSentAt) return 'confirmation';
  const missesLink =
    joinUrlFor(event, registration) && !registration.joinLinkSentAt;
  return missesLink ? 'join_link' : null;
}

const absolute = (calendar: RsvpCalendar | null) =>
  calendar && {
    googleUrl: calendar.googleUrl,
    icsUrl: getAbsoluteAppUrl(calendar.icsPath),
  };

function emailOf(
  kind: RsvpEmailKind,
  event: RsvpEvent,
  registration: RsvpRegistration & { email: string },
): RsvpEmail {
  const form = formOf(event);
  const lang = pickRsvpLang(form, [registration.lang]);
  const joinUrl = joinUrlFor(event, registration);
  return {
    kind,
    to: registration.email,
    lang,
    firstName: registration.firstName,
    attendance: registration.attendance,
    title: localiseRsvpForm(form, lang).title,
    startsAt: event.startsAt,
    timeZone: event.timeZone,
    joinUrl,
    pageUrl: rsvpPageUrl(event, lang),
    calendar: absolute(calendarFor(event, registration)),
    // With and without the link are two emails: a guest who switches to live after an attempt
    // whose answer was lost must still get the link.
    idempotencyKey: `rsvp:${registration.id}:${kind}${joinUrl ? ':link' : ''}`,
  };
}

/**
 * Send the guest the email they should have had by now, if any. Each is sent once: the RSVP is
 * marked before sending, so of two requests at once only one sends. When both attempts fail, the
 * mark is taken back and the next request tries again, until the event ends. If the server stops
 * between the mark and the sending, that email is lost; the page shows the same.
 *
 * Runs after the answer to the guest and never throws: the RSVP itself is already saved.
 */
export async function sendDueRsvpEmail(
  { eventSlug, sub }: { eventSlug: string; sub: string },
  send: (email: RsvpEmail) => Promise<void>,
  { db }: DbConfig,
): Promise<void> {
  try {
    const event = await findVisibleEvent(eventSlug, { db });
    if (!event || eventState(event, new Date()) === 'ended') return;
    const registration = await findRsvpRegistration(
      { eventId: event.id, sub },
      { db },
    );
    const kind = registration && dueEmail(event, registration);
    const to = registration?.email;
    if (!kind || !to) return;

    const email = emailOf(kind, event, { ...registration, email: to });
    const claim = {
      registration,
      kind,
      hasJoinLink: email.joinUrl !== null,
      at: new Date(),
    };
    if (!(await claimRsvpEmail(claim, { db }))) return;
    try {
      await send(email).catch(() => send(email));
    } catch (error) {
      await releaseRsvpEmail(claim, { db });
      throw error;
    }
  } catch (error) {
    // Not the message: it can carry the address.
    const { code, name } = (error ?? {}) as { code?: unknown; name?: string };
    console.error('rsvp: could not send an email:', code ?? name);
  }
}
