import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { and, eq, isNull, sql, type AnyColumn } from 'drizzle-orm';
import {
  people,
  referralCodes,
  rsvpEvents,
  rsvpRegistrations,
  type ReferralCode,
  type RsvpEvent,
  type RsvpRegistration,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { referralCodeCandidates } from '../referral-code';
import { findReferralCode } from './queries';

export type UpsertRsvpInput = Pick<
  RsvpRegistration,
  | 'sub'
  | 'personId'
  | 'email'
  | 'firstName'
  | 'lastName'
  | 'attendance'
  | 'answers'
  | 'lang'
  | 'contactConsentAt'
  | 'participantsConsentAt'
  | 'rawRef'
  | 'referrerPersonId'
  | 'utm'
>;

/** The value this statement tried to insert, inside ON CONFLICT DO UPDATE. */
const incoming = (column: AnyColumn) =>
  sql`excluded.${sql.identifier(column.name)}`;

/** A consent that stays given keeps its first time; one that is not given is withdrawn. */
const keepConsentTime = (column: AnyColumn) =>
  sql`CASE WHEN ${incoming(
    column,
  )} IS NULL THEN NULL ELSE COALESCE(${column}, ${incoming(column)}) END`;

const keepFirst = (column: AnyColumn) =>
  sql`COALESCE(${column}, ${incoming(column)})`;

/**
 * Save the one RSVP of an account for an event, checked against `event`. Null, and nothing
 * saved, when the event is no longer the one the caller read: the caller starts again. The lock
 * holds off changes to the event until this commits.
 *
 * One statement writes the row, so two simultaneous first requests leave one row and neither
 * fails. Nobody becomes their own referrer, also when their profile is newer than the caller's
 * read. On a repeat:
 *   - the answers, names, email, attendance and language are replaced, and so are the consents;
 *   - the first referrer stays, with the `ref` that named them. While there is no referrer, a
 *     `ref` that resolves to one is taken. The first UTM values stay;
 *   - `person_id` is left alone: `linkRsvpsToPerson` fills it.
 */
export async function upsertRsvpRegistration(
  { event, input }: { event: RsvpEvent; input: UpsertRsvpInput },
  { db }: DbConfig,
): Promise<RsvpRegistration | null> {
  return db.transaction(async (tx) => {
    const [latest] = await tx
      .select()
      .from(rsvpEvents)
      .where(eq(rsvpEvents.id, event.id))
      .for('share');
    if (!isDeepStrictEqual(latest, event)) return null;
    return writeRegistration(event.id, input, { db: tx });
  });
}

async function writeRegistration(
  eventId: number,
  input: UpsertRsvpInput,
  { db }: { db: Pick<DbConfig['db'], 'insert'> },
): Promise<RsvpRegistration> {
  const t = rsvpRegistrations;
  const [row] = await db
    .insert(t)
    .values({
      ...input,
      eventId,
      referrerPersonId: sql`(SELECT ${people.id} FROM ${people} WHERE ${people.id} = ${input.referrerPersonId}::integer AND ${people.sub} IS DISTINCT FROM ${input.sub})`,
    })
    .onConflictDoUpdate({
      target: [t.eventId, t.sub],
      set: {
        email: incoming(t.email),
        firstName: incoming(t.firstName),
        lastName: incoming(t.lastName),
        attendance: incoming(t.attendance),
        answers: incoming(t.answers),
        lang: incoming(t.lang),
        contactConsentAt: keepConsentTime(t.contactConsentAt),
        participantsConsentAt: keepConsentTime(t.participantsConsentAt),
        rawRef: sql`CASE WHEN ${t.referrerPersonId} IS NULL AND ${incoming(
          t.referrerPersonId,
        )} IS NOT NULL THEN ${incoming(t.rawRef)} ELSE ${keepFirst(
          t.rawRef,
        )} END`,
        referrerPersonId: keepFirst(t.referrerPersonId),
        utm: keepFirst(t.utm),
        updatedAt: sql`now()`,
      },
    })
    .returning();
  if (!row) throw new Error('Failed to save the RSVP');
  return row as RsvpRegistration;
}

/**
 * A guest who asked only for the recording now also joins live. Only that changes, so it never
 * brings back a consent or an answer changed at the same time, and an attendance that is already
 * live stays as it is. The end of the event is checked once both rows are locked, in the order a
 * save locks them: no wait can come between the check and the write.
 */
export async function addLiveAttendance(
  { eventId, sub }: { eventId: number; sub: string },
  { db }: DbConfig,
): Promise<'saved' | 'event_ended' | 'not_registered'> {
  const t = rsvpRegistrations;
  return db.transaction(async (tx) => {
    const [event] = await tx
      .select({ endsAt: rsvpEvents.endsAt })
      .from(rsvpEvents)
      .where(eq(rsvpEvents.id, eventId))
      .for('share');
    const [own] = await tx
      .select({ id: t.id, attendance: t.attendance })
      .from(t)
      .where(and(eq(t.eventId, eventId), eq(t.sub, sub)))
      .for('update');
    if (!event || event.endsAt.getTime() <= Date.now()) return 'event_ended';
    if (!own) return 'not_registered';
    if (own.attendance === 'recording')
      await tx
        .update(t)
        .set({ attendance: 'both', updatedAt: sql`now()` })
        .where(eq(t.id, own.id));
    return 'saved';
  });
}

/**
 * Complete the RSVPs an account made before it had a profile, for every event. The account
 * counts as created by the RSVP when the profile is newer than it. A referrer who turns out to
 * be the person themself is removed. `updated_at` stays: it is the guest's own last change. Safe
 * to repeat: only rows without a person change.
 */
export async function linkRsvpsToPerson(
  { sub, personId }: { sub: string; personId: number },
  { db }: DbConfig,
): Promise<void> {
  const t = rsvpRegistrations;
  await db
    .update(t)
    .set({
      personId,
      createdAccount: sql`COALESCE((SELECT ${people.createdAt} >= ${t.createdAt} FROM ${people} WHERE ${people.id} = ${personId}), false)`,
      referrerPersonId: sql`NULLIF(${t.referrerPersonId}, ${personId}::integer)`,
    })
    .where(and(eq(t.sub, sub), isNull(t.personId)));
}

type RsvpEmailClaim = {
  registration: Pick<RsvpRegistration, 'id' | 'attendance'>;
  kind: 'confirmation' | 'join_link';
  hasJoinLink: boolean;
  /** Names this attempt. */
  at: Date;
};

const emailMark = (kind: RsvpEmailClaim['kind']) =>
  kind === 'confirmation'
    ? rsvpRegistrations.confirmationSentAt
    : rsvpRegistrations.joinLinkSentAt;

/**
 * Mark an email as sent, just before sending it. False when another request has it, or when the
 * guest changed their attendance since it was read: that change then sends the right one.
 */
export async function claimRsvpEmail(
  claim: RsvpEmailClaim,
  { db }: DbConfig,
): Promise<boolean> {
  const t = rsvpRegistrations;
  const rows = await db
    .update(t)
    .set({
      ...(claim.kind === 'confirmation'
        ? { confirmationSentAt: claim.at }
        : {}),
      // The link can have been sent already, on its own.
      ...(claim.hasJoinLink
        ? {
            joinLinkSentAt: sql`COALESCE(${t.joinLinkSentAt}, ${sql.param(
              claim.at,
              t.joinLinkSentAt,
            )}::timestamptz)`,
          }
        : {}),
    })
    .where(
      and(
        eq(t.id, claim.registration.id),
        eq(t.attendance, claim.registration.attendance),
        isNull(emailMark(claim.kind)),
      ),
    )
    .returning();
  return rows.length > 0;
}

/** Take back the mark of an email that could not be sent, so that a later request tries again. */
export async function releaseRsvpEmail(
  claim: RsvpEmailClaim,
  { db }: DbConfig,
): Promise<void> {
  const t = rsvpRegistrations;
  await db
    .update(t)
    .set({
      ...(claim.kind === 'confirmation' ? { confirmationSentAt: null } : {}),
      // Only this attempt's own mark.
      joinLinkSentAt: sql`NULLIF(${t.joinLinkSentAt}, ${sql.param(
        claim.at,
        t.joinLinkSentAt,
      )}::timestamptz)`,
    })
    .where(
      and(eq(t.id, claim.registration.id), eq(emailMark(claim.kind), claim.at)),
    );
}

/** The person's invite code, made from their nickname the first time and fixed from then on. */
export async function ensureReferralCode(
  { personId, nickname }: { personId: number; nickname: string | null },
  { db }: DbConfig,
): Promise<string> {
  const existing = await findReferralCode({ personId }, { db });
  if (existing) return existing;

  const candidates = referralCodeCandidates(nickname, () =>
    randomBytes(4).toString('hex'),
  );
  for (const code of candidates) {
    const [row] = (await db
      .insert(referralCodes)
      .values({ personId, code })
      .onConflictDoNothing()
      .returning()) as ReferralCode[];
    if (row) return row.code;
    // Either the code is someone else's, or another request just gave this person theirs.
    const raced = await findReferralCode({ personId }, { db });
    if (raced) return raced;
  }
  throw new Error('No free referral code');
}
