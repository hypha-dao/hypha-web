import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { and, eq, isNull, lt, lte, or, sql, type AnyColumn } from 'drizzle-orm';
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
import { storedEmail, withReadableEmail } from './stored-email';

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
> & {
  /**
   * What a save does to the address of an RSVP that exists:
   *   - `account`: the sign-in's address, or none when it has none. A waiting link stops working;
   *   - `refresh`: the same, but only while the address comes from the sign-in;
   *   - `keep`: nothing.
   */
  emailChange: 'account' | 'refresh' | 'keep';
};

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
 *   - the answers, names, attendance and language are replaced, and so are the consents;
 *   - the email follows `emailChange`, decided on the row as it is then: a link used meanwhile
 *     is not undone;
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

/** The email columns of a repeat. A new address gets the event details again. */
function emailColumns(change: UpsertRsvpInput['emailChange']) {
  const t = rsvpRegistrations;
  const fromAccount = sql`${t.emailSource} IS NOT DISTINCT FROM 'account'`;
  switch (change) {
    case 'keep':
      return {};
    case 'refresh':
      return {
        email: sql`CASE WHEN ${fromAccount} THEN ${incoming(t.email)} ELSE ${
          t.email
        } END`,
      };
    case 'account':
      return {
        email: incoming(t.email),
        emailSource: incoming(t.emailSource),
        ...forNewAddress,
        confirmationSentAt: sql`CASE WHEN ${fromAccount} THEN ${t.confirmationSentAt} END`,
        joinLinkSentAt: sql`CASE WHEN ${fromAccount} THEN ${t.joinLinkSentAt} END`,
      };
  }
}

/** Nothing sent to it yet, and no link of another one works any more. */
const forNewAddress = {
  emailConfirmedAt: null,
  emailLinkNonce: null,
  confirmationSentAt: null,
  joinLinkSentAt: null,
};

async function writeRegistration(
  eventId: number,
  { emailChange, ...input }: UpsertRsvpInput,
  { db }: { db: Pick<DbConfig['db'], 'insert'> },
): Promise<RsvpRegistration> {
  const t = rsvpRegistrations;
  const [row] = await db
    .insert(t)
    .values({
      ...input,
      eventId,
      email: storedEmail(input.email, { eventId, sub: input.sub }),
      emailSource: input.email === null ? null : 'account',
      referrerPersonId: sql`(SELECT ${people.id} FROM ${people} WHERE ${people.id} = ${input.referrerPersonId}::integer AND ${people.sub} IS DISTINCT FROM ${input.sub})`,
    })
    .onConflictDoUpdate({
      target: [t.eventId, t.sub],
      set: {
        ...emailColumns(emailChange),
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
  return withReadableEmail(row as RsvpRegistration);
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

type Own = { eventId: number; sub: string };
const ownRow = ({ eventId, sub }: Own) =>
  and(eq(rsvpRegistrations.eventId, eventId), eq(rsvpRegistrations.sub, sub));

/** The guest's row as it is, held until the transaction ends. */
async function lockOwnRow(
  where: ReturnType<typeof and>,
  { db }: { db: Pick<DbConfig['db'], 'select'> },
): Promise<RsvpRegistration | null> {
  const [row] = await db
    .select()
    .from(rsvpRegistrations)
    .where(where)
    .for('update');
  return row ? withReadableEmail(row) : null;
}

/**
 * The sign-in's address, and no link works any more. Decided on the row as it is then: a new address
 * gets the event details, the same one does not get them twice.
 */
export async function takeAccountEmail(
  { email, ...own }: Own & { email: string },
  { db }: DbConfig,
): Promise<void> {
  await db.transaction(async (tx) => {
    const last = await lockOwnRow(ownRow(own), { db: tx });
    const same = last?.emailSource === 'account' && last.email === email;
    await tx
      .update(rsvpRegistrations)
      .set(
        same
          ? { emailLinkNonce: null }
          : {
              email: storedEmail(email, own),
              emailSource: 'account',
              ...forNewAddress,
            },
      )
      .where(ownRow(own));
  });
}

/** Stay with the address the RSVP has: no link works any more. False when it has another one by now. */
export async function keepEmail(
  { email, ...own }: Own & { email: string },
  { db }: DbConfig,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const last = await lockOwnRow(ownRow(own), { db: tx });
    if (last?.email !== email) return false;
    await tx
      .update(rsvpRegistrations)
      .set({ emailLinkNonce: null })
      .where(ownRow(own));
    return true;
  });
}

/** One link a minute and ten per RSVP. */
export const EMAIL_LINK_GAP_MS = 60_000;
export const EMAIL_LINK_MAX = 10;

type ReplacedLink = Pick<
  RsvpRegistration,
  'emailLinkNonce' | 'emailLinkSentAt'
>;

/**
 * Make `nonce` the RSVP's only working link, and return what it replaced, for `undoEmailLink`. Null,
 * and nothing changed, when a limit is reached: checked here too, for two requests at once. The last
 * address stays until the link is sent.
 */
export async function startEmailLink(
  { nonce, at, ...own }: Own & { nonce: string; at: Date },
  { db }: DbConfig,
): Promise<ReplacedLink | null> {
  const t = rsvpRegistrations;
  return db.transaction(async (tx) => {
    const last = await lockOwnRow(
      and(
        ownRow(own),
        lt(t.emailLinkCount, EMAIL_LINK_MAX),
        or(
          isNull(t.emailLinkSentAt),
          lte(t.emailLinkSentAt, new Date(at.getTime() - EMAIL_LINK_GAP_MS)),
        ),
      ),
      { db: tx },
    );
    if (!last) return null;
    await tx
      .update(t)
      .set({
        emailLinkNonce: nonce,
        emailLinkSentAt: at,
        emailLinkCount: sql`${t.emailLinkCount} + 1`,
      })
      .where(ownRow(own));
    const { emailLinkNonce, emailLinkSentAt } = last;
    return { emailLinkNonce, emailLinkSentAt };
  });
}

/** The link is sent: the guest left the last address. Nothing when the link was already used. */
export async function leaveEmail(
  { nonce }: { nonce: string },
  { db }: DbConfig,
): Promise<void> {
  const t = rsvpRegistrations;
  await db
    .update(t)
    .set({
      email: null,
      emailSource: null,
      ...forNewAddress,
      emailLinkNonce: nonce,
    })
    .where(eq(t.emailLinkNonce, nonce));
}

/**
 * A link that could not be sent does not count, also when the guest chose another address meanwhile.
 * What was there before it works again only while nothing else replaced it.
 */
export async function undoEmailLink(
  {
    nonce,
    before,
    ...own
  }: Own & {
    nonce: string;
    before: ReplacedLink;
  },
  { db }: DbConfig,
): Promise<void> {
  const t = rsvpRegistrations;
  const waiting = sql`${t.emailLinkNonce} IS NOT DISTINCT FROM ${nonce}`;
  const sentAt = before.emailLinkSentAt?.toISOString() ?? null;
  await db
    .update(t)
    .set({
      emailLinkNonce: sql`CASE WHEN ${waiting} THEN ${before.emailLinkNonce}::text ELSE ${t.emailLinkNonce} END`,
      emailLinkSentAt: sql`CASE WHEN ${waiting} THEN ${sentAt}::timestamptz ELSE ${t.emailLinkSentAt} END`,
      emailLinkCount: sql`${t.emailLinkCount} - 1`,
    })
    .where(ownRow(own));
}

/** Save the address its owner confirmed. False when the link is not the waiting one any more. */
export async function saveConfirmedEmail(
  {
    registration,
    email,
    nonce,
    at,
  }: {
    registration: Pick<RsvpRegistration, 'id' | 'eventId' | 'sub'>;
    email: string;
    nonce: string;
    at: Date;
  },
  { db }: DbConfig,
): Promise<boolean> {
  const t = rsvpRegistrations;
  const rows = await db
    .update(t)
    .set({
      email: storedEmail(email, registration),
      emailSource: 'confirmed',
      ...forNewAddress,
      emailConfirmedAt: at,
    })
    .where(and(eq(t.id, registration.id), eq(t.emailLinkNonce, nonce)))
    .returning();
  return rows.length > 0;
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
  registration: Pick<
    RsvpRegistration,
    'id' | 'attendance' | 'email' | 'emailSource' | 'emailConfirmedAt'
  >;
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
 * guest changed their attendance or address since it was read: that change then sends the right one.
 */
export async function claimRsvpEmail(
  claim: RsvpEmailClaim,
  { db }: DbConfig,
): Promise<boolean> {
  const t = rsvpRegistrations;
  return db.transaction(async (tx) => {
    // Stored, the same address looks different each time: compared once it is readable.
    const last = await lockOwnRow(eq(t.id, claim.registration.id), { db: tx });
    if (last?.email !== claim.registration.email) return false;
    const rows = await tx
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
          sql`${t.emailSource} IS NOT DISTINCT FROM ${claim.registration.emailSource}`,
          sql`${t.emailConfirmedAt} IS NOT DISTINCT FROM ${sql.param(
            claim.registration.emailConfirmedAt,
            t.emailConfirmedAt,
          )}::timestamptz`,
          isNull(emailMark(claim.kind)),
        ),
      )
      .returning();
    return rows.length > 0;
  });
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
