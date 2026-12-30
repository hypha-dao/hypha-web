import { and, eq } from 'drizzle-orm';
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
  return row ?? null;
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
  return row ?? null;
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
