import type { Person } from '../types';

/**
 * The `people` columns the member home reads, with the nulls the table stores.
 */
export type ResolvedPersonRow = {
  id: number;
  slug: string;
  name: string | null;
  surname: string | null;
  nickname: string | null;
  avatarUrl: string | null;
  description: string | null;
  location: string | null;
  address: string | null;
  preferredCurrency: string | null;
};

const orNull = <T>(value: T | undefined): T | null => value ?? null;

/**
 * The row of a person the caller has already read from the same database, so it is not read
 * a second time. The domain `Person` turns a stored null into undefined; this turns it back,
 * so what is built from the row (and its JSON) is the same as after a fresh read.
 *
 * Null when the person is not the one asked for or has no slug: the caller then reads the row.
 */
export function resolvedPersonRow(
  person: Person | null | undefined,
  personId: number,
): ResolvedPersonRow | null {
  if (!person || person.id !== personId || !person.slug) return null;
  return {
    id: person.id,
    slug: person.slug,
    name: orNull(person.name),
    surname: orNull(person.surname),
    nickname: orNull(person.nickname),
    avatarUrl: orNull(person.avatarUrl),
    description: orNull(person.description),
    location: orNull(person.location),
    address: orNull(person.address),
    preferredCurrency: orNull(person.preferredCurrency),
  };
}
