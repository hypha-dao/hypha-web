import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  people,
  type Person as DbPerson,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { isUniqueViolation } from '../../common/server/unique-violation';
import { walletAddressKey } from './signup-wallet';

/** The database side of `createAccountProfile`. Rows, not `Person`: that one hides the account. */

export async function findPersonRowBySub(
  sub: string,
  { db }: DbConfig,
): Promise<DbPerson | null> {
  const [row] = await db
    .select()
    .from(people)
    .where(eq(people.sub, sub))
    .limit(1);
  return row ?? null;
}

/** `email` in lower case. Stored ones match in any case, so there can be more than one. */
export async function findPeopleByEmail(
  email: string,
  { db }: DbConfig,
): Promise<DbPerson[]> {
  return db
    .select()
    .from(people)
    .where(eq(sql`lower(btrim(${people.email}))`, email))
    .orderBy(asc(people.id));
}

/** Older profiles can hold the address without its `0x`. */
export async function findPersonRowByWallet(
  address: string,
  { db }: DbConfig,
): Promise<DbPerson | null> {
  const key = walletAddressKey(address);
  const [row] = await db
    .select()
    .from(people)
    .where(inArray(sql`lower(btrim(${people.address}))`, [key, `0x${key}`]))
    .limit(1);
  return row ?? null;
}

export async function findTakenSlugs(
  slugs: string[],
  { db }: DbConfig,
): Promise<Set<string>> {
  const rows = await db
    .select({ slug: people.slug })
    .from(people)
    .where(inArray(people.slug, slugs));
  return new Set(rows.flatMap(({ slug }) => (slug ? [slug] : [])));
}

/** Null when another request attached the profile, or took one of the unique values, first. */
export async function claimPersonWithoutAccount(
  {
    id,
    ...values
  }: {
    id: number;
    sub: string;
    address: string;
    name: string;
    surname: string;
    nickname: string;
    slug: string;
  },
  { db }: DbConfig,
): Promise<DbPerson | null> {
  try {
    const [row] = (await db
      .update(people)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(people.id, id), isNull(people.sub)))
      .returning()) as DbPerson[];
    return row ?? null;
  } catch (error) {
    if (isUniqueViolation(error)) return null;
    throw error;
  }
}

/** Null, and nothing saved, when the account, email, wallet or slug was taken meanwhile. */
export async function insertPersonIfFree(
  values: {
    sub: string;
    email: string;
    address: string;
    name: string;
    surname: string;
    nickname: string;
    slug: string;
  },
  { db }: DbConfig,
): Promise<DbPerson | null> {
  const [row] = (await db
    .insert(people)
    .values(values)
    .onConflictDoNothing()
    .returning()) as DbPerson[];
  return row ?? null;
}
