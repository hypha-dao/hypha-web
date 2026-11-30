import { DbConfig } from '../../server';
import { people } from '@hypha-platform/storage-postgres';
import { mapToDomainPerson, personColumns } from './queries';
import { isMissingPrimaryOrientationColumn } from './primary-orientation-column';
import { writeNetworkOffer } from './network-offer';
import {
  isSameWalletAddress,
  WALLET_ADDRESS_CHANGE_ERROR,
} from './signup-wallet';
import { Person } from '../types';
import { eq, sql } from 'drizzle-orm';
import type { DatabaseInstance } from '../../common/server/types';

type PersonWrite = {
  slug: string;
  email: string | null;
  sub?: string;
  name?: string;
  surname?: string;
  nickname?: string;
  description?: string;
  location?: string;
  address?: string;
  avatarUrl?: string;
  leadImageUrl?: string;
  preferredCurrency?: string;
  links?: string[];
};

function firstExecuteRow(result: unknown): Record<string, unknown> | undefined {
  const row = Array.isArray(result)
    ? result[0]
    : result && typeof result === 'object' && 'rows' in result
    ? (result as { rows?: unknown[] }).rows?.[0]
    : undefined;
  return row && typeof row === 'object'
    ? (row as Record<string, unknown>)
    : undefined;
}

function asDate(value: unknown): Date {
  if (value instanceof Date) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    return new Date(value);
  }
  return new Date();
}

function personFromSqlRow(row: Record<string, unknown>) {
  const links = row.links;
  return mapToDomainPerson({
    id: Number(row.id),
    slug: typeof row.slug === 'string' ? row.slug : undefined,
    name: typeof row.name === 'string' ? row.name : null,
    surname: typeof row.surname === 'string' ? row.surname : null,
    email: typeof row.email === 'string' ? row.email : null,
    avatarUrl: typeof row.avatar_url === 'string' ? row.avatar_url : null,
    leadImageUrl:
      typeof row.lead_image_url === 'string' ? row.lead_image_url : null,
    description: typeof row.description === 'string' ? row.description : null,
    location: typeof row.location === 'string' ? row.location : null,
    nickname: typeof row.nickname === 'string' ? row.nickname : null,
    address: typeof row.web3_address === 'string' ? row.web3_address : null,
    preferredCurrency:
      typeof row.preferred_currency === 'string'
        ? row.preferred_currency
        : null,
    links: Array.isArray(links) ? (links as string[]) : [],
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at),
  });
}

/** Insert without `primary_orientation` so signup works before migration 0080. */
async function insertPersonWithoutOrientation(
  db: DatabaseInstance,
  person: PersonWrite,
) {
  const result = await db.execute(sql`
    insert into people (
      slug, sub, avatar_url, lead_image_url, description, email, location,
      name, surname, nickname, web3_address, preferred_currency, links
    ) values (
      ${person.slug},
      ${person.sub ?? null},
      ${person.avatarUrl ?? null},
      ${person.leadImageUrl ?? null},
      ${person.description ?? null},
      ${person.email},
      ${person.location ?? null},
      ${person.name ?? null},
      ${person.surname ?? null},
      ${person.nickname ?? null},
      ${person.address ?? null},
      ${person.preferredCurrency ?? null},
      ${JSON.stringify(person.links ?? [])}::jsonb
    )
    returning id, slug, avatar_url, lead_image_url, description, email,
      location, name, surname, nickname, web3_address, preferred_currency,
      links, created_at, updated_at
  `);
  const row = firstExecuteRow(result);
  if (!row) throw new Error('Failed to create person');
  return personFromSqlRow(row);
}

export type CreatePersonConfig = DbConfig;

type PersonColumnRow = Parameters<typeof mapToDomainPerson>[0];

/**
 * `DatabaseInstance` is a union of drivers. Drizzle drops the generic
 * `.returning(fields)` overload on that union, so the column list is applied
 * with a type assertion. `personColumns()` omits `primary_orientation`, which
 * keeps the write valid before migration 0080.
 */
function returningWithoutOrientation(query: { returning(): unknown }) {
  return (
    query as unknown as {
      returning(
        fields: ReturnType<typeof personColumns>,
      ): Promise<PersonColumnRow[]>;
    }
  ).returning(personColumns());
}

export const createPerson = async (
  person: Person,
  { db }: CreatePersonConfig,
) => {
  const slug = person.nickname?.toLowerCase().replace(/\s+/g, '-') || '';
  const { primaryOrientation, networkOffer, ...profile } = person;
  const accountId = person.sub?.trim();
  const insertData = {
    ...profile,
    email: person.email || null,
    slug,
    ...(accountId ? { sub: accountId } : {}),
  };
  let created: Person;
  try {
    const [dbPerson] = await returningWithoutOrientation(
      db.insert(people).values(insertData),
    );
    if (!dbPerson) {
      throw new Error('Failed to create person');
    }
    created = mapToDomainPerson(dbPerson);
  } catch (error) {
    if (!isMissingPrimaryOrientationColumn(error)) throw error;
    created = await insertPersonWithoutOrientation(db, {
      slug,
      sub: accountId,
      email: person.email || null,
      name: person.name,
      surname: person.surname,
      nickname: person.nickname,
      description: person.description,
      location: person.location,
      address: person.address,
      avatarUrl: person.avatarUrl,
      leadImageUrl: person.leadImageUrl,
      preferredCurrency: person.preferredCurrency,
      links: person.links,
    });
  }
  if (
    primaryOrientation !== 'member' &&
    primaryOrientation !== 'builder' &&
    primaryOrientation !== 'investor'
  ) {
    return created;
  }

  try {
    const updated = await updatePersonPrimaryOrientation(
      { id: created.id, primaryOrientation },
      { db },
    );
    if (networkOffer?.trim()) {
      await writeNetworkOffer(db, created.id, networkOffer);
    }
    return { ...updated, networkOffer: networkOffer?.trim() || null };
  } catch (error) {
    if (isMissingPrimaryOrientationColumn(error)) return created;
    throw error;
  }
};

/**
 * Write the welcome form onto the same database the profile page reads.
 * `sub` comes from the verified Privy token, not the SQL default, so the
 * row stays attached to this account. A second submit fills that row
 * instead of leaving an empty profile behind a unique-email error.
 */
export async function saveSignupProfile(
  person: Person & { sub: string },
  config: CreatePersonConfig,
) {
  const { db } = config;
  const sub = person.sub.trim();
  if (!sub) throw new Error('Missing account id');

  const [bySub] = await db
    .select({ id: people.id, sub: people.sub })
    .from(people)
    .where(eq(people.sub, sub))
    .limit(1);

  let existingId = bySub?.id ?? null;
  const email = person.email?.trim().toLowerCase();
  if (existingId == null && email) {
    const [byEmail] = await db
      .select({ id: people.id, sub: people.sub })
      .from(people)
      .where(eq(sql`lower(${people.email})`, email))
      .limit(1);
    if (byEmail?.sub && byEmail.sub !== sub) {
      throw new Error('people_email_unique');
    }
    existingId = byEmail?.id ?? null;
  }

  if (existingId == null) {
    return createPerson({ ...person, sub }, config);
  }

  const [current] = await db
    .select(personColumns())
    .from(people)
    .where(eq(people.id, existingId))
    .limit(1);
  if (!current) {
    return createPerson({ ...person, sub }, config);
  }

  const kept = mapToDomainPerson(current);
  // A re-submit keeps the profile on the wallet it already has. Moving it to
  // another wallet is refused, not done silently.
  if (
    kept.address?.trim() &&
    person.address?.trim() &&
    !isSameWalletAddress(kept.address, person.address)
  ) {
    throw new Error(WALLET_ADDRESS_CHANGE_ERROR);
  }
  return updatePerson(
    {
      ...kept,
      name: person.name,
      surname: person.surname,
      nickname: person.nickname,
      description: person.description || kept.description,
      email: person.email || kept.email,
      location: person.location || kept.location,
      address: person.address || kept.address,
      avatarUrl: person.avatarUrl || kept.avatarUrl,
      leadImageUrl: person.leadImageUrl || kept.leadImageUrl,
      links: person.links?.length ? person.links : kept.links,
      primaryOrientation: person.primaryOrientation,
      networkOffer: person.networkOffer,
      sub,
      id: existingId,
    },
    config,
  );
}

export const updatePerson = async (
  person: Person,
  { db }: CreatePersonConfig,
) => {
  const slug = person.nickname?.toLowerCase().replace(/\s+/g, '-') || '';
  const { primaryOrientation, networkOffer, ...profile } = person;
  const updateData = {
    ...profile,
    email: person.email || null,
    slug,
  };
  const [dbPerson] = await returningWithoutOrientation(
    db.update(people).set(updateData).where(eq(people.id, person.id)),
  );
  if (!dbPerson) {
    throw new Error('Failed to update person');
  }
  const updated = mapToDomainPerson(dbPerson);
  const offer =
    typeof networkOffer === 'string' ? networkOffer.trim() || null : undefined;
  if (typeof networkOffer === 'string') {
    await writeNetworkOffer(db, person.id, networkOffer);
  }
  const withOffer = <T extends { networkOffer?: string | null }>(
    personRow: T,
  ) =>
    offer === undefined ? personRow : { ...personRow, networkOffer: offer };
  if (
    primaryOrientation !== 'member' &&
    primaryOrientation !== 'builder' &&
    primaryOrientation !== 'investor'
  ) {
    return withOffer(updated);
  }
  try {
    const oriented = await updatePersonPrimaryOrientation(
      { id: person.id, primaryOrientation },
      { db },
    );
    return withOffer(oriented);
  } catch (error) {
    if (isMissingPrimaryOrientationColumn(error)) return withOffer(updated);
    throw error;
  }
};

export const updatePersonPrimaryOrientation = async (
  {
    id,
    primaryOrientation,
  }: {
    id: number;
    primaryOrientation: 'member' | 'builder' | 'investor';
  },
  { db }: CreatePersonConfig,
) => {
  const [dbPerson] = await db
    .update(people)
    .set({ primaryOrientation, updatedAt: new Date() })
    .where(eq(people.id, id))
    .returning();
  if (!dbPerson) {
    throw new Error('Failed to update orientation');
  }
  return mapToDomainPerson(dbPerson);
};

export const updatePersonNetworkHorizon = async (
  {
    id,
    networkHorizon,
  }: {
    id: number;
    networkHorizon: 'spaces' | 'network';
  },
  { db }: CreatePersonConfig,
) => {
  const [dbPerson] = await db
    .update(people)
    .set({ networkHorizon, updatedAt: new Date() })
    .where(eq(people.id, id))
    .returning();
  if (!dbPerson) {
    throw new Error('Failed to update network horizon');
  }
  return mapToDomainPerson(dbPerson);
};

export type DeletePersonInput = {
  id: number;
};
export const deletePerson = async (
  { id }: DeletePersonInput,
  { db }: DbConfig,
) => {
  return await db.delete(people).where(eq(people.id, id));
};
