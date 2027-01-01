import { createHash } from 'node:crypto';
import type {
  RsvpEvent,
  RsvpRegistration,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { findPrivyVerifiedEmail } from '../../common/server/privy-verified-email';
import { RSVP_EMAIL_LINK_SECONDS } from '../../common/server/sign-rsvp-email-jwt';
import {
  localiseRsvpForm,
  pickRsvpLang,
  rsvpFormSchema,
  type RsvpForm,
} from '../form';
import type {
  MyRsvp,
  PublicRsvpEvent,
  RsvpCalendar,
  RsvpEmailStatus,
  RsvpErrorCode,
  RsvpEventState,
  RsvpIssue,
} from '../types';
import { joinLiveBodySchema, rsvpBodySchema } from '../validation';
import {
  joinUrlFor,
  registrationIdOf,
  rsvpCalendar,
  rsvpCalendarFile,
} from './calendar';
import {
  addLiveAttendance,
  ensureReferralCode,
  linkRsvpsToPerson,
  upsertRsvpRegistration,
  type UpsertRsvpInput,
} from './mutations';
import {
  findReferrerPersonId,
  findRsvpEventBySlug,
  findRsvpPerson,
  findRsvpRegistration,
  findRsvpRegistrationById,
  type RsvpPerson,
} from './queries';

export type RsvpResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: RsvpErrorCode; issues?: RsvpIssue[] };

export const fail = (
  error: RsvpErrorCode,
): { ok: false; error: RsvpErrorCode } => ({
  ok: false,
  error,
});

export function eventState(event: RsvpEvent, now: Date): RsvpEventState {
  if (event.endsAt.getTime() <= now.getTime()) return 'ended';
  return event.status === 'open' ? 'open' : 'closed';
}

/** An event people may know about. A draft reads as if it did not exist. */
export async function findVisibleEvent(slug: string, { db }: DbConfig) {
  const event = await findRsvpEventBySlug({ slug }, { db });
  return event && event.status !== 'draft' ? event : null;
}

/** Whoever the event names, by their profile. */
export const isOrganiser = (
  event: Pick<RsvpEvent, 'organiserPersonIds'>,
  person: Pick<RsvpPerson, 'id'> | null,
): boolean => person !== null && event.organiserPersonIds.includes(person.id);

/** The stored form, checked again: it is JSON that a person wrote. */
export function formOf(event: RsvpEvent): RsvpForm {
  const parsed = rsvpFormSchema.safeParse(event.form);
  if (!parsed.success)
    throw new Error(`The form of ${event.slug} is not valid`);
  return parsed.data;
}

/**
 * Names the stored form, texts included: a new wording can change what an answer means. Postgres
 * keeps the keys of a jsonb value in one order, so the same form always gives the same version.
 */
export const rsvpFormVersion = (event: Pick<RsvpEvent, 'form'>): string =>
  createHash('sha256')
    .update(JSON.stringify(event.form))
    .digest('hex')
    .slice(0, 16);

/** The event for anyone. Built field by field, so a new column is never exposed by accident. `langs` are the wanted languages, best first. */
export async function getPublicRsvpEvent(
  { eventSlug, langs }: { eventSlug: string; langs: readonly string[] },
  { db }: DbConfig,
): Promise<RsvpResult<PublicRsvpEvent>> {
  const event = await findVisibleEvent(eventSlug, { db });
  if (!event) return fail('event_not_found');
  const form = formOf(event);
  const lang = pickRsvpLang(form, langs);
  const { title, questions, participantsConsent } = localiseRsvpForm(
    form,
    lang,
  );
  return {
    ok: true,
    value: {
      slug: event.slug,
      title,
      startsAt: event.startsAt.toISOString(),
      endsAt: event.endsAt.toISOString(),
      timeZone: event.timeZone,
      state: eventState(event, new Date()),
      lang,
      availableLangs: Object.keys(form.texts),
      formVersion: rsvpFormVersion(event),
      questions,
      participantsConsent,
    },
  };
}

/** The invite code is an extra: a failure here never hides a saved RSVP. */
async function inviteCodeFor(person: RsvpPerson, { db }: DbConfig) {
  try {
    return await ensureReferralCode(
      { personId: person.id, nickname: person.nickname },
      { db },
    );
  } catch (error) {
    console.error(
      'rsvp: could not give an invite code:',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/** The calendar is an extra too: without it, the RSVP still shows. */
export function calendarFor(
  event: RsvpEvent,
  registration: RsvpRegistration,
): RsvpCalendar | null {
  try {
    return rsvpCalendar(event, formOf(event), registration, new Date());
  } catch (error) {
    console.error(
      'rsvp: could not make the calendar links:',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/**
 * Complete the RSVPs of an account that has a profile. A failure never hides a saved RSVP: the
 * account's next request tries again. Only the error's code or name is logged.
 */
async function tryLinkRsvps(
  sub: string,
  person: RsvpPerson | null,
  { db }: DbConfig,
) {
  if (!person) return;
  try {
    await linkRsvpsToPerson({ sub, personId: person.id }, { db });
  } catch (error) {
    const { code, name } = (error ?? {}) as { code?: string; name?: string };
    console.error('rsvp: could not link the RSVPs:', code ?? name);
  }
}

export function emailStatusOf(
  registration: Pick<
    RsvpRegistration,
    'email' | 'emailSource' | 'emailLinkNonce' | 'emailLinkSentAt'
  >,
  now: Date,
): RsvpEmailStatus {
  const { email, emailSource, emailLinkNonce, emailLinkSentAt } = registration;
  if (email) return emailSource === 'confirmed' ? 'confirmed' : 'account';
  if (!emailLinkNonce) return 'none';
  const endsAt =
    (emailLinkSentAt?.getTime() ?? 0) + RSVP_EMAIL_LINK_SECONDS * 1000;
  return endsAt > now.getTime() ? 'waiting' : 'expired';
}

async function toMyRsvp(
  event: RsvpEvent,
  registration: RsvpRegistration | null,
  person: RsvpPerson | null,
  { db }: DbConfig,
): Promise<MyRsvp> {
  const account = {
    hasProfile: person !== null,
    isOrganiser: isOrganiser(event, person),
  };
  if (!registration) {
    return {
      ...account,
      registration: null,
      joinUrl: null,
      calendar: null,
      inviteCode: null,
    };
  }
  return {
    ...account,
    registration: {
      email: registration.email,
      emailStatus: emailStatusOf(registration, new Date()),
      firstName: registration.firstName,
      lastName: registration.lastName,
      attendance: registration.attendance,
      answers: registration.answers,
      contactConsent: registration.contactConsentAt !== null,
      participantsConsent: registration.participantsConsentAt !== null,
      createdAt: registration.createdAt.toISOString(),
      updatedAt: registration.updatedAt.toISOString(),
    },
    joinUrl: joinUrlFor(event, registration),
    calendar: calendarFor(event, registration),
    inviteCode: person ? await inviteCodeFor(person, { db }) : null,
  };
}

/**
 * The account's own RSVP for an event, or `registration: null`. `sub` must come from a verified
 * token. If the account got its profile since, this completes its RSVPs.
 */
export async function getMyRsvp(
  { eventSlug, sub }: { eventSlug: string; sub: string },
  { db }: DbConfig,
): Promise<RsvpResult<MyRsvp>> {
  const event = await findVisibleEvent(eventSlug, { db });
  if (!event) return fail('event_not_found');

  const [registration, person] = await Promise.all([
    findRsvpRegistration({ eventId: event.id, sub }, { db }),
    findRsvpPerson({ sub }, { db }),
  ]);
  await tryLinkRsvps(sub, person, { db });
  return {
    ok: true,
    value: await toMyRsvp(event, registration, person, { db }),
  };
}

/**
 * The calendar file behind a signed link, as the event and the RSVP are now. Null when the link is
 * not valid, or no longer: it works until the event ends.
 */
export async function getRsvpCalendarFile(
  { eventSlug, token }: { eventSlug: string; token: string },
  { db }: DbConfig,
): Promise<string | null> {
  const id = registrationIdOf(token);
  if (!id) return null;
  const [event, registration] = await Promise.all([
    findVisibleEvent(eventSlug, { db }),
    findRsvpRegistrationById({ id }, { db }),
  ]);
  if (!event || registration?.eventId !== event.id) return null;
  return rsvpCalendarFile(event, formOf(event), registration, new Date());
}

/**
 * The account's saved RSVP, now also live. `sub` must come from a verified token. Also for a closed
 * event, as any change to an RSVP, but not once it has ended.
 */
export async function joinMyRsvpLive(
  { eventSlug, sub, body }: { eventSlug: string; sub: string; body: unknown },
  { db }: DbConfig,
): Promise<RsvpResult<MyRsvp>> {
  if (!joinLiveBodySchema.safeParse(body).success) return fail('invalid_rsvp');
  const event = await findVisibleEvent(eventSlug, { db });
  if (!event) return fail('event_not_found');
  const outcome = await addLiveAttendance({ eventId: event.id, sub }, { db });
  return outcome === 'saved'
    ? getMyRsvp({ eventSlug, sub }, { db })
    : fail(outcome);
}

/**
 * The sign-in's address for this save, and what it does to a saved one. An RSVP needs none: a
 * wallet sign-in has no address, and another one comes later, through its own link.
 */
async function emailForSave(
  sub: string,
  choice: 'account' | 'other' | undefined,
  existing: RsvpRegistration | null,
): Promise<Pick<UpsertRsvpInput, 'email' | 'emailChange'> | null> {
  // What is saved stays until the link to the other one is sent (`setMyRsvpEmail`).
  if (choice === 'other') return { email: null, emailChange: 'keep' };
  // A page from before this choice, or a guest who did not touch it.
  const untouched = choice === undefined && existing !== null;
  if (untouched && existing.emailSource !== 'account')
    return { email: null, emailChange: 'keep' };

  const account = await findPrivyVerifiedEmail(sub);
  if (account.ok && (account.email || !untouched))
    return {
      email: account.email,
      emailChange: untouched ? 'refresh' : 'account',
    };
  // A guest already registered can always change the RSVP: the stored email was verified too.
  return existing?.emailSource === 'account'
    ? { email: null, emailChange: 'keep' }
    : null;
}

/**
 * Save the account's RSVP, new or repeated. `sub` must come from a verified token; the email is
 * read from that account, never from the body. A closed or past event takes no new RSVP, but a
 * guest who has one can still change it, so a consent can always be withdrawn. When the event
 * changes during the save, everything is checked again against the new version.
 */
export async function saveMyRsvp(
  request: { eventSlug: string; sub: string; body: unknown },
  { db }: DbConfig,
): Promise<RsvpResult<MyRsvp>> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await trySaveMyRsvp(request, { db });
    if (result) return result;
  }
  throw new Error('The event kept changing during the save');
}

/** Null when the event changed after it was read here. */
async function trySaveMyRsvp(
  { eventSlug, sub, body }: { eventSlug: string; sub: string; body: unknown },
  { db }: DbConfig,
): Promise<RsvpResult<MyRsvp> | null> {
  const event = await findVisibleEvent(eventSlug, { db });
  if (!event) return fail('event_not_found');

  const now = new Date();
  const state = eventState(event, now);
  const existing = await findRsvpRegistration(
    { eventId: event.id, sub },
    { db },
  );
  if (state !== 'open' && !existing) {
    return fail(state === 'ended' ? 'event_ended' : 'rsvp_closed');
  }

  const form = formOf(event);
  // Before the answers are checked: those to an old form can look wrong against the new one.
  const { formVersion } = (body ?? {}) as { formVersion?: unknown };
  if (
    typeof formVersion === 'string' &&
    formVersion !== rsvpFormVersion(event)
  ) {
    return fail('form_changed');
  }
  const parsed = rsvpBodySchema(form.questions).safeParse(body);
  if (!parsed.success) {
    return {
      ...fail('invalid_rsvp'),
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    };
  }
  const input = parsed.data;

  const person = await findRsvpPerson({ sub }, { db });
  // One source for the whole name: a sent first name without a last name means there is none.
  const [firstName, lastName] = input.firstName
    ? [input.firstName, input.lastName]
    : [person?.name?.trim(), person?.surname?.trim()];
  if (!firstName) return fail('name_required');

  const address = await emailForSave(sub, input.emailChoice, existing);
  if (!address) return fail('account_lookup_failed');

  const referrerPersonId = input.ref
    ? await findReferrerPersonId({ ref: input.ref }, { db })
    : null;

  const lang = pickRsvpLang(form, input.lang ? [input.lang] : []);
  // Nobody can agree to a text the event does not have.
  const sharesWithParticipants =
    input.participantsConsent &&
    localiseRsvpForm(form, lang).participantsConsent !== null;

  const saved = await upsertRsvpRegistration(
    {
      event,
      input: {
        sub,
        personId: person?.id ?? null,
        ...address,
        firstName,
        lastName: lastName || null,
        attendance: input.attendance,
        answers: input.answers,
        lang,
        contactConsentAt: input.contactConsent ? now : null,
        participantsConsentAt: sharesWithParticipants ? now : null,
        rawRef: input.ref ?? null,
        referrerPersonId,
        utm: input.utm ?? null,
      },
    },
    { db },
  );
  if (!saved) return null;
  // Also the RSVPs of other events, made before the profile.
  await tryLinkRsvps(sub, person, { db });
  return { ok: true, value: await toMyRsvp(event, saved, person, { db }) };
}
