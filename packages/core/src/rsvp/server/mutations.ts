import { randomBytes } from 'node:crypto';
import { and, eq, isNull, sql, type AnyColumn } from 'drizzle-orm';
import {
  people,
  referralCodes,
  rsvpRegistrations,
  type ReferralCode,
  type RsvpRegistration,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { referralCodeCandidates } from '../referral-code';
import { findReferralCode } from './queries';

export type UpsertRsvpInput = Pick<
  RsvpRegistration,
  | 'eventId'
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
 * Save the one RSVP of an account for an event. One statement, so two simultaneous first
 * requests leave one row and neither fails. On a repeat:
 *   - the answers, names, email, attendance and language are replaced, and so are the consents;
 *   - the first referrer stays, with the `ref` that named them. While there is no referrer, a
 *     `ref` that resolves to one is taken. The first UTM values stay;
 *   - nobody becomes their own referrer: the profile may have been linked after the caller read it;
 *   - `person_id` is left alone: `linkRsvpsToPerson` fills it.
 */
export async function upsertRsvpRegistration(
  input: UpsertRsvpInput,
  { db }: DbConfig,
): Promise<RsvpRegistration> {
  const t = rsvpRegistrations;
  /** The new referrer, unless it is the guest: `person_id` here is the row's latest value. */
  const newReferrer = sql`NULLIF(${incoming(t.referrerPersonId)}, ${
    t.personId
  })`;
  const [row] = await db
    .insert(t)
    .values(input)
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
        rawRef: sql`CASE WHEN ${
          t.referrerPersonId
        } IS NULL AND ${newReferrer} IS NOT NULL THEN ${incoming(
          t.rawRef,
        )} ELSE ${keepFirst(t.rawRef)} END`,
        referrerPersonId: sql`COALESCE(${t.referrerPersonId}, ${newReferrer})`,
        utm: keepFirst(t.utm),
        updatedAt: sql`now()`,
      },
    })
    .returning();
  if (!row) throw new Error('Failed to save the RSVP');
  return row as RsvpRegistration;
}

/**
 * Complete the RSVPs an account made before it had a profile, for every event. The account
 * counts as created by the RSVP when the profile is newer than it. A referrer who turns out to
 * be the person themself is removed. Safe to repeat: only rows without a person change.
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
      updatedAt: sql`now()`,
    })
    .where(and(eq(t.sub, sub), isNull(t.personId)));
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
