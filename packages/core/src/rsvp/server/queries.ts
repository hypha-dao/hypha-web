import { and, asc, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  people,
  referralCodes,
  rsvpEvents,
  rsvpRegistrations,
  type RsvpEvent,
  type RsvpRegistration,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { normaliseReferralCode } from '../referral-code';
import { withReadableEmail } from './stored-email';

/** The event row, drafts and join link included: callers decide what leaves the server. */
export async function findRsvpEventBySlug(
  { slug }: { slug: string },
  { db }: DbConfig,
): Promise<RsvpEvent | null> {
  const [row] = await db
    .select()
    .from(rsvpEvents)
    .where(eq(rsvpEvents.slug, slug))
    .limit(1);
  return row ?? null;
}

export async function findRsvpEventById(
  { id }: { id: number },
  { db }: DbConfig,
): Promise<RsvpEvent | null> {
  const [row] = await db
    .select()
    .from(rsvpEvents)
    .where(eq(rsvpEvents.id, id))
    .limit(1);
  return row ?? null;
}

/** One account's registration. `sub` must come from a verified token. */
export async function findRsvpRegistration(
  { eventId, sub }: { eventId: number; sub: string },
  { db }: DbConfig,
): Promise<RsvpRegistration | null> {
  const [row] = await db
    .select()
    .from(rsvpRegistrations)
    .where(
      and(
        eq(rsvpRegistrations.eventId, eventId),
        eq(rsvpRegistrations.sub, sub),
      ),
    )
    .limit(1);
  return row ? withReadableEmail(row) : null;
}

/** A registration by its own id, which must come from a link signed here. */
export async function findRsvpRegistrationById(
  { id }: { id: string },
  { db }: DbConfig,
): Promise<RsvpRegistration | null> {
  const [row] = await db
    .select()
    .from(rsvpRegistrations)
    .where(eq(rsvpRegistrations.id, id))
    .limit(1);
  return row ? withReadableEmail(row) : null;
}

export type RsvpPerson = {
  id: number;
  name: string | null;
  surname: string | null;
  nickname: string | null;
};

/**
 * The profile of an account, if it has one. Its own narrow read: `findPersonBySub` throws on an
 * incomplete profile, and an RSVP must be saved anyway.
 */
export async function findRsvpPerson(
  { sub }: { sub: string },
  { db }: DbConfig,
): Promise<RsvpPerson | null> {
  const [row] = await db
    .select({
      id: people.id,
      name: people.name,
      surname: people.surname,
      nickname: people.nickname,
    })
    .from(people)
    .where(eq(people.sub, sub))
    .limit(1);
  return row ?? null;
}

/** The person a `ref` belongs to, or null when no code matches. */
export async function findReferrerPersonId(
  { ref }: { ref: string },
  { db }: DbConfig,
): Promise<number | null> {
  const [row] = await db
    .select({ personId: referralCodes.personId })
    .from(referralCodes)
    .where(eq(referralCodes.code, normaliseReferralCode(ref)))
    .limit(1);
  return row?.personId ?? null;
}

export async function findReferralCode(
  { personId }: { personId: number },
  { db }: DbConfig,
): Promise<string | null> {
  const [row] = await db
    .select({ code: referralCodes.code })
    .from(referralCodes)
    .where(eq(referralCodes.personId, personId))
    .limit(1);
  return row?.code ?? null;
}

/**
 * Every registration of an event, oldest first, with the columns its organisers get and no other.
 * The profile is found by the account, so it is right also for a guest who got one and has not
 * come back since: only their next visit links the two (`linkRsvpsToPerson`).
 */
export async function listRsvpsForExport(
  { eventId }: { eventId: number },
  { db }: DbConfig,
) {
  const t = rsvpRegistrations;
  const referrers = alias(people, 'referrers');
  const rows = await db
    .select({
      eventId: t.eventId,
      sub: t.sub,
      firstName: t.firstName,
      lastName: t.lastName,
      email: t.email,
      emailSource: t.emailSource,
      emailConfirmedAt: t.emailConfirmedAt,
      emailLinkNonce: t.emailLinkNonce,
      attendance: t.attendance,
      contactConsentAt: t.contactConsentAt,
      participantsConsentAt: t.participantsConsentAt,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      lang: t.lang,
      answers: t.answers,
      rawRef: t.rawRef,
      utm: t.utm,
      profileSlug: people.slug,
      hasProfile: sql<boolean>`${people.id} IS NOT NULL`,
      isNew: sql<boolean>`CASE WHEN ${t.personId} IS NULL THEN COALESCE(${people.createdAt} >= ${t.createdAt}, false) ELSE ${t.createdAccount} END`,
      referrer: referrers.nickname,
      referrerSlug: referrers.slug,
    })
    .from(t)
    .leftJoin(people, eq(people.sub, t.sub))
    // Nobody invited themself, also before the link above removes it.
    .leftJoin(
      referrers,
      and(
        eq(referrers.id, t.referrerPersonId),
        sql`${referrers.sub} IS DISTINCT FROM ${t.sub}`,
      ),
    )
    .where(eq(t.eventId, eventId))
    .orderBy(asc(t.createdAt), asc(t.id));
  return rows.map(({ eventId, sub, ...row }) => ({
    ...row,
    email: withReadableEmail({ eventId, sub, email: row.email }).email,
  }));
}
