import 'server-only';

import { and, asc, inArray, isNull, notLike, or, sql } from 'drizzle-orm';
import { people, spaces } from '@hypha-platform/storage-postgres';

import type { DbConfig } from '../../server';
import { SPACE_ACTOR_SUB_PREFIX } from './space-actor-person';

/**
 * Lookups behind the member list of the AI-client API (#2610 batch 4a): who an on-chain address
 * is in Hypha. Only the columns the list may show or needs to decide are read; email, the
 * account id and anything else of a profile never leave here.
 */

/** A list of addresses as SQL literals for `in (...)`; callers pass checked lowercase addresses. */
const addressList = (addresses: string[]) =>
  sql.join(
    addresses.map((address) => sql`${address}`),
    sql`, `,
  );

export type RosterPersonRow = {
  id: number;
  /** Lowercase wallet address; used to match, never shown. */
  address: string;
  slug: string | null;
  name: string | null;
  surname: string | null;
  nickname: string | null;
};

/**
 * The people whose wallet is one of `addresses` (lowercase). One person per address: the
 * address is unique per person (`people_web3_address_lower_unique`). Space actors are not people.
 */
export async function findPeopleByAddresses(
  { addresses }: { addresses: string[] },
  { db }: DbConfig,
): Promise<RosterPersonRow[]> {
  if (addresses.length === 0) return [];
  const rows = await db
    .select({
      id: people.id,
      address: people.address,
      slug: people.slug,
      name: people.name,
      surname: people.surname,
      nickname: people.nickname,
    })
    .from(people)
    .where(
      and(
        sql`lower(btrim(${people.address})) in (${addressList(addresses)})`,
        or(
          isNull(people.sub),
          notLike(people.sub, `${SPACE_ACTOR_SUB_PREFIX}%`),
        ),
      ),
    )
    .orderBy(asc(people.id));
  return rows.map((row) => ({
    id: row.id,
    address: (row.address ?? '').trim().toLowerCase(),
    slug: row.slug,
    name: row.name,
    surname: row.surname,
    nickname: row.nickname,
  }));
}

/**
 * People by id, for showing owners and team members of a Pipeline deal. Same columns as the
 * roster lookup; space actors are not people.
 */
export async function findPeopleByIds(
  { ids }: { ids: readonly number[] },
  { db }: DbConfig,
): Promise<RosterPersonRow[]> {
  const unique = [
    ...new Set(ids.filter((id) => Number.isInteger(id) && id > 0)),
  ];
  if (unique.length === 0) return [];
  const rows = await db
    .select({
      id: people.id,
      address: people.address,
      slug: people.slug,
      name: people.name,
      surname: people.surname,
      nickname: people.nickname,
    })
    .from(people)
    .where(
      and(
        inArray(people.id, unique),
        or(
          isNull(people.sub),
          notLike(people.sub, `${SPACE_ACTOR_SUB_PREFIX}%`),
        ),
      ),
    )
    .orderBy(asc(people.id));
  return rows.map((row) => ({
    id: row.id,
    address: (row.address ?? '').trim().toLowerCase(),
    slug: row.slug,
    name: row.name,
    surname: row.surname,
    nickname: row.nickname,
  }));
}

export type RosterSpaceRow = {
  id: number;
  /** Lowercase executor address; used to match, never shown. */
  address: string;
  slug: string;
  title: string;
  web3SpaceId: number | null;
  archived: boolean;
};

/** Spaces whose address is one of `addresses` (lowercase); active ones first, then oldest. */
export async function findSpacesByAddresses(
  { addresses }: { addresses: string[] },
  { db }: DbConfig,
): Promise<RosterSpaceRow[]> {
  if (addresses.length === 0) return [];
  const rows = await db
    .select({
      id: spaces.id,
      address: spaces.address,
      slug: spaces.slug,
      title: spaces.title,
      web3SpaceId: spaces.web3SpaceId,
      archived: spaces.isArchived,
    })
    .from(spaces)
    .where(sql`lower(btrim(${spaces.address})) in (${addressList(addresses)})`)
    .orderBy(asc(spaces.isArchived), asc(spaces.id));
  return rows.map((row) => ({
    id: row.id,
    address: (row.address ?? '').trim().toLowerCase(),
    slug: row.slug,
    title: row.title,
    web3SpaceId: row.web3SpaceId,
    archived: row.archived,
  }));
}
