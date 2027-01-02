import type { PaginatedResponse, PaginationParams } from '../../common/types';
import { Person } from '../types';
import {
  people,
  Person as DbPerson,
  memberships,
  spaces,
  documents,
} from '@hypha-platform/storage-postgres';
import {
  sql,
  eq,
  inArray,
  and,
  notLike,
  or,
  isNull,
  ne,
  type SQL,
} from 'drizzle-orm';
import invariant from 'tiny-invariant';
import { DatabaseInstance, DbConfig } from '../../server';
import {
  isMissingPrimaryOrientationColumn,
  readPrimaryOrientation,
} from './primary-orientation-column';
import { isMissingNetworkOfferColumn, readNetworkOffer } from './network-offer';
import { SPACE_ACTOR_SUB_PREFIX } from './space-actor-person';

const nullToUndefined = <T>(value: T | null): T | undefined =>
  value === null ? undefined : value;

/**
 * Keep the pseudo-people that represent spaces out of human-facing directories.
 * They exist only to own signals a space authored on an integration's behalf.
 */
const isHumanPerson = () =>
  or(isNull(people.sub), notLike(people.sub, `${SPACE_ACTOR_SUB_PREFIX}%`));

/**
 * Columns that exist before migration 0080. Selecting `primary_orientation`
 * here makes every profile read fail when that column has not been added yet,
 * and the menu then stays on "My Profile".
 */
export const personColumns = () => {
  return {
    id: people.id,
    sub: people.sub,
    slug: people.slug,
    avatarUrl: people.avatarUrl,
    description: people.description,
    email: people.email,
    location: people.location,
    name: people.name,
    surname: people.surname,
    nickname: people.nickname,
    createdAt: people.createdAt,
    updatedAt: people.updatedAt,
    address: people.address,
    leadImageUrl: people.leadImageUrl,
    preferredCurrency: people.preferredCurrency,
    links: people.links,
  };
};

export const getDefaultFields = () => {
  return {
    ...personColumns(),
    total: sql<number>`cast(count(*) over() as integer)`,
  };
};

/** What `readNetworkOffer` makes of the stored value: trimmed, and null when empty or unset. */
const normalizeNetworkOffer = (value: unknown): string | null =>
  typeof value === 'string' ? value.trim() || null : null;

/**
 * One person with `primary_orientation` and `network_offer`, in a single query.
 *
 * Every query is an HTTP round trip to the database, and this read opens every authenticated
 * request, so the two later columns are selected with the row instead of in two more queries.
 * A database that does not have one of them yet (before its migration) refuses the single
 * query; only then does the read fall back to the three separate ones, which tolerate a
 * missing column each on its own. The result is the same either way.
 */
async function findOnePerson(
  db: DatabaseInstance,
  where: SQL | undefined,
): Promise<Person | null> {
  let row;
  try {
    [row] = await db
      .select({
        ...personColumns(),
        primaryOrientation: sql<string | null>`primary_orientation`,
        networkOffer: sql<string | null>`network_offer`,
      })
      .from(people)
      .where(where)
      .limit(1);
  } catch (error) {
    if (
      !isMissingPrimaryOrientationColumn(error) &&
      !isMissingNetworkOfferColumn(error)
    ) {
      throw error;
    }
    const [dbPerson] = await db
      .select(personColumns())
      .from(people)
      .where(where)
      .limit(1);
    return mapPersonRow(db, dbPerson);
  }
  if (!row) return null;
  return mapToDomainPerson({
    ...row,
    networkOffer: normalizeNetworkOffer(row.networkOffer),
  });
}

/** The separate reads of the two later columns, for a database that lacks one of them. */
async function mapPersonRow(
  db: DatabaseInstance,
  dbPerson: { id: number } | undefined,
) {
  if (!dbPerson) return null;
  const primaryOrientation = await readPrimaryOrientation(db, dbPerson.id);
  const networkOffer = await readNetworkOffer(db, dbPerson.id);
  return mapToDomainPerson({ ...dbPerson, primaryOrientation, networkOffer });
}

export const mapToDomainPerson = (
  dbPerson: Partial<DbPerson> & { networkOffer?: string | null },
): Person => {
  invariant(dbPerson.slug, 'Person must have a slug');
  invariant(dbPerson.createdAt, 'Person must have createdAt');
  invariant(dbPerson.updatedAt, 'Person must have updatedAt');

  return {
    id: dbPerson.id!,
    name: nullToUndefined(dbPerson.name ?? null),
    surname: nullToUndefined(dbPerson.surname ?? null),
    email: nullToUndefined(dbPerson.email ?? null),
    slug: dbPerson.slug,
    // Never filled in: the account id stays off the domain `Person` (#790). See `Person.sub`.
    sub: undefined,
    avatarUrl: nullToUndefined(dbPerson.avatarUrl ?? null),
    leadImageUrl: nullToUndefined(dbPerson.leadImageUrl ?? null),
    description: nullToUndefined(dbPerson.description ?? null),
    location: nullToUndefined(dbPerson.location ?? null),
    nickname: nullToUndefined(dbPerson.nickname ?? null),
    address: nullToUndefined(dbPerson.address ?? null),
    preferredCurrency: nullToUndefined(dbPerson.preferredCurrency ?? null),
    primaryOrientation:
      dbPerson.primaryOrientation === 'member' ||
      dbPerson.primaryOrientation === 'builder' ||
      dbPerson.primaryOrientation === 'investor'
        ? dbPerson.primaryOrientation
        : null,
    networkOffer:
      typeof dbPerson.networkOffer === 'string'
        ? dbPerson.networkOffer
        : dbPerson.networkOffer === null
        ? null
        : undefined,
    links: nullToUndefined(dbPerson.links ?? null),
    createdAt: dbPerson.createdAt!,
    updatedAt: dbPerson.updatedAt!,
  };
};

export type FindAllPeopleConfig = {
  db: DatabaseInstance;
  pagination: PaginationParams<Person>;
};

export const findAllPeople = async (config: FindAllPeopleConfig) => {
  const {
    db,
    pagination: { page = 1, pageSize = 10 },
  } = config;

  const offset = (page - 1) * pageSize;

  type ResultRow = Partial<DbPerson> & { total: number };
  const dbPeople = (await db
    .select(getDefaultFields())
    .from(people)
    .where(isHumanPerson())
    .limit(pageSize)
    .offset(offset)) as ResultRow[];

  const total = dbPeople[0]?.total ?? 0;
  const totalPages = Math.ceil(total / pageSize);

  return {
    data: dbPeople.map((row) => mapToDomainPerson(row)),
    pagination: {
      total,
      page,
      pageSize,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
};

export type FindAllPeopleWithoutPaginationConfig = {
  db: DatabaseInstance;
};

const PAYABLE_ADDRESS = /^0x[a-fA-F0-9]{40}$/;

export type PayablePerson = {
  id: number;
  name: string;
  surname: string;
  avatarUrl: string | null;
  address: string;
  slug: string;
};

/**
 * People a transfer can pay. Skips rows that cannot be a recipient instead of
 * failing the whole directory when one profile is incomplete.
 */
export const listPayablePeople = async ({
  db,
}: FindAllPeopleWithoutPaginationConfig): Promise<PayablePerson[]> => {
  const rows = await db
    .select({
      id: people.id,
      name: people.name,
      surname: people.surname,
      avatarUrl: people.avatarUrl,
      address: people.address,
      slug: people.slug,
    })
    .from(people)
    .where(isHumanPerson());

  return rows.flatMap((person) => {
    const address = person.address?.trim() ?? '';
    if (!person.id || !PAYABLE_ADDRESS.test(address)) return [];
    return [
      {
        id: person.id,
        name: person.name ?? '',
        surname: person.surname ?? '',
        avatarUrl: person.avatarUrl ?? null,
        address,
        slug: person.slug ?? '',
      },
    ];
  });
};

export const findAllPeopleWithoutPagination = async ({
  db,
}: FindAllPeopleWithoutPaginationConfig): Promise<Person[]> => {
  type ResultRow = Partial<DbPerson>;
  const dbPeople = (await db
    .select({
      id: people.id,
      slug: people.slug,
      avatarUrl: people.avatarUrl,
      description: people.description,
      email: people.email,
      location: people.location,
      name: people.name,
      surname: people.surname,
      nickname: people.nickname,
      createdAt: people.createdAt,
      updatedAt: people.updatedAt,
      address: people.address,
      leadImageUrl: people.leadImageUrl,
    })
    .from(people)
    .where(isHumanPerson())) as ResultRow[];

  return dbPeople.map(mapToDomainPerson);
};

export type FindPersonByIdInput = {
  id: number;
};

export const findPersonById = async (
  { id }: FindPersonByIdInput,
  { db }: DbConfig,
) => {
  return findOnePerson(db, eq(people.id, id));
};

export type FindPersonByWeb3AddressInput = {
  address: string;
};
export const findPersonByWeb3Address = async (
  { address }: FindPersonByWeb3AddressInput,
  { db }: DbConfig,
) => {
  return findOnePerson(
    db,
    eq(sql`upper(${people.address})`, address.toUpperCase()),
  );
};

export type FindPeopleByWeb3AddressesInput = {
  addresses: string[];
};
export const findPeopleByWeb3Addresses = async (
  { addresses }: FindPeopleByWeb3AddressesInput,
  { db }: DbConfig,
) => {
  if (addresses.length === 0) return [];

  const upperAddresses = addresses.map((addr) => addr.toUpperCase());
  const dbPeople = await db
    .select(personColumns())
    .from(people)
    .where(inArray(sql`upper(${people.address})`, upperAddresses));

  return dbPeople.map(mapToDomainPerson);
};

export type FindPersonByEmailInput = {
  email: string;
};
export const findPersonByEmail = async (
  { email }: FindPersonByEmailInput,
  { db }: DbConfig,
) => {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  return findOnePerson(db, eq(sql`lower(${people.email})`, normalized));
};

export type FindPersonBySpaceIdInput = { spaceId: number };
export type FindPersonBySpaceIdConfig = {
  db: DatabaseInstance;
  pagination: PaginationParams<Person>;
  searchTerm?: string;
};
export const findPersonBySpaceId = async (
  { spaceId }: FindPersonBySpaceIdInput,
  { db, searchTerm, ...config }: FindPersonBySpaceIdConfig,
) => {
  const {
    pagination: { page = 1, pageSize = 10 },
  } = config;

  const offset = (page - 1) * pageSize;

  type ResultRow = Partial<DbPerson> & { total: number };

  const whereConditions = [eq(memberships.spaceId, spaceId)];

  if (searchTerm) {
    const term = `%${searchTerm}%`;
    whereConditions.push(
      sql`(${people.name} ILIKE ${term} OR ${people.surname} ILIKE ${term} OR ${people.nickname} ILIKE ${term} OR ${people.email} ILIKE ${term})`,
    );
  }

  const result = (await db
    .select(getDefaultFields())
    .from(people)
    .innerJoin(memberships, eq(memberships.personId, people.id))
    .where(and(...whereConditions))
    .limit(pageSize)
    .offset(offset)) as ResultRow[];

  const total = result[0]?.total ?? 0;
  const totalPages = Math.ceil(total / pageSize);

  return {
    data: result.map(mapToDomainPerson),
    pagination: {
      total,
      page,
      pageSize,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
};

export type FindPeopleBySpaceSlugInput = {
  spaceSlug: string;
};
export type FindPeopleBySpaceSlugConfig = {
  db: DatabaseInstance;
  pagination: PaginationParams<Person>;
};

export const findPeopleBySpaceSlug = async (
  { spaceSlug }: FindPeopleBySpaceSlugInput,
  { db, ...config }: FindPeopleBySpaceSlugConfig,
) => {
  const {
    pagination: { page = 1, pageSize = 10 },
  } = config;

  const offset = (page - 1) * pageSize;

  type ResultRow = Partial<DbPerson> & { total: number };
  const result = (await db
    .select(getDefaultFields())
    .from(people)
    .innerJoin(memberships, eq(memberships.personId, people.id))
    .innerJoin(spaces, eq(memberships.spaceId, spaces.id))
    .where(eq(spaces.slug, spaceSlug))
    .limit(pageSize)
    .offset(offset)) as ResultRow[];

  const total = result[0]?.total ?? 0;
  const totalPages = Math.ceil(total / pageSize);

  return {
    data: result.map(mapToDomainPerson),
    pagination: {
      total,
      page,
      pageSize,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
};

export type FindPersonsBySlugInput = {
  slugs: Array<string>;
};
export const findPersonsBySlug = async (
  { slugs }: FindPersonsBySlugInput,
  { db }: DbConfig,
) => {
  if (slugs.length === 0) return [];

  const persons = await db
    .select(personColumns())
    .from(people)
    .where(inArray(people.slug, slugs));

  return persons.map(mapToDomainPerson);
};

export type FindPersonBySlugInput = {
  slug: string;
};
export const findPersonBySlug = async (
  { slug }: FindPersonBySlugInput,
  { db }: DbConfig,
) => {
  return findOnePerson(db, eq(people.slug, slug));
};

export const findSelf = async ({ db }: DbConfig) => {
  try {
    // Awaited here so a failed read is reported by the catch below.
    return await findOnePerson(db, sql`sub = auth.user_id()`);
  } catch (error) {
    console.error('Error finding authenticated user:', error);
    throw error instanceof Error
      ? new Error('Error finding authenticated user', { cause: error })
      : new Error(String(error));
  }
};

export const verifyAuth = async ({ db }: DbConfig) => {
  try {
    const { rows } = await db.execute(
      sql<{ user_id: string }>`SELECT user_id from auth.user_id()`,
    );
    const user_id = rows[0]?.user_id;
    return !!user_id;
  } catch {
    return false;
  }
};

export const findPersonByAddresses = async (
  addresses: string[],
  {
    pagination,
    searchTerm,
  }: { pagination?: PaginationParams<Person>; searchTerm?: string },
  { db }: DbConfig,
): Promise<PaginatedResponse<Person>> => {
  console.debug('findPersonByAddresses', { searchTerm });
  const uniqueAddresses = Array.from(new Set(addresses));

  const hasPagination =
    pagination?.page != null && pagination?.pageSize != null;
  const page = pagination?.page ?? 1;
  const pageSize = pagination?.pageSize ?? uniqueAddresses.length;
  const offset = hasPagination ? (page - 1) * pageSize : 0;

  const whereConditions = [inArray(people.address, uniqueAddresses)];

  if (searchTerm) {
    const term = `%${searchTerm}%`;
    whereConditions.push(
      sql`(${people.name} ILIKE ${term} OR ${people.surname} ILIKE ${term} OR ${people.nickname} ILIKE ${term} OR ${people.email} ILIKE ${term})`,
    );
  }

  const [totalResult] = await db
    .select({ count: sql<number>`count(*)` })
    .from(people)
    .where(and(...whereConditions));

  const total = Number(totalResult?.count ?? 0);
  const totalPages = hasPagination ? Math.ceil(total / pageSize) : 1;
  const hasNextPage = hasPagination ? page < totalPages : false;
  const hasPreviousPage = hasPagination ? page > 1 : false;

  type ResultRow = Partial<DbPerson> & { total: number };
  const resultQuery = db
    .select(getDefaultFields())
    .from(people)
    .where(and(...whereConditions));

  const result = hasPagination
    ? ((await resultQuery.offset(offset).limit(pageSize)) as ResultRow[])
    : ((await resultQuery) as ResultRow[]);

  return {
    data: result.map(mapToDomainPerson),
    pagination: {
      total,
      page,
      pageSize: hasPagination ? pageSize : total,
      totalPages,
      hasNextPage,
      hasPreviousPage,
    },
  };
};

export const findDocumentsCreatorsForNotifications = async (
  {
    proposalIds,
  }: {
    proposalIds: number[];
  },
  { db }: DbConfig,
) => {
  return await db
    .select({
      slug: people.slug,
      spaceTitle: spaces.title,
      spaceSlug: spaces.slug,
      proposalSlug: documents.slug,
      proposalTitle: documents.title,
      proposalLabel: documents.label,
      proposalState: documents.state,
    })
    .from(documents)
    .innerJoin(people, eq(documents.creatorId, people.id))
    .innerJoin(spaces, eq(documents.spaceId, spaces.id))
    .where(inArray(documents.web3ProposalId, proposalIds))
    .groupBy(documents.id, people.slug, spaces.slug, spaces.title);
};

export type NetworkPersonHit = {
  id: number;
  slug: string | null;
  name: string | null;
  surname: string | null;
  nickname: string | null;
  avatarUrl: string | null;
};

/** People outside the caller's spaces, matched by name. Humans only. */
export async function searchNetworkPeople(
  {
    query,
    excludePersonId,
    limit = 8,
  }: { query: string; excludePersonId: number; limit?: number },
  { db }: DbConfig,
): Promise<NetworkPersonHit[]> {
  const term = query.trim();
  if (term.length < 2) return [];
  const like = `%${term}%`;
  const rows = await db
    .select({
      id: people.id,
      slug: people.slug,
      name: people.name,
      surname: people.surname,
      nickname: people.nickname,
      avatarUrl: people.avatarUrl,
    })
    .from(people)
    .where(
      and(
        isHumanPerson(),
        ne(people.id, excludePersonId),
        sql`(${people.name} ILIKE ${like} OR ${people.surname} ILIKE ${like} OR ${people.nickname} ILIKE ${like})`,
      ),
    )
    .orderBy(people.id)
    .limit(Math.min(Math.max(limit, 1), 12));
  return rows;
}

export type FindPersonBySubInput = {
  sub: string;
};
/** The local id of the person with this subject, in whichever database `db` is. */
export const findPersonIdBySub = async (
  { sub }: FindPersonBySubInput,
  { db }: DbConfig,
) => {
  const [person] = await db
    .select({ id: people.id })
    .from(people)
    .where(eq(people.sub, sub))
    .limit(1);
  return person?.id ?? null;
};

/**
 * Add the row of a person with this subject and nothing else, unless one exists (K155). Safe when
 * two first requests race: the unique subject keeps one row, and the second reads it back.
 * `created` is true only for the call that wrote it.
 */
export const insertPersonSubIfNone = async (
  { sub }: FindPersonBySubInput,
  { db }: DbConfig,
): Promise<{ id: number; created: boolean }> => {
  // Plain SQL naming only `sub` and `id`: Drizzle's insert lists every column of the schema, so a
  // channel database whose `people` table lags behind the app's (a column added later) would
  // refuse it. The other columns take the table's own defaults.
  const result = await db.execute(
    sql`insert into people (sub) values (${sub}) on conflict (sub) do nothing returning id`,
  );
  const inserted = (result as unknown as { rows?: { id: number | string }[] })
    .rows?.[0];
  if (inserted) return { id: Number(inserted.id), created: true };
  const id = await findPersonIdBySub({ sub }, { db });
  if (id === null)
    throw new Error('the person row was neither written nor found');
  return { id, created: false };
};

export const findPersonBySub = async (
  { sub }: FindPersonBySubInput,
  { db }: DbConfig,
) => {
  return findOnePerson(db, eq(people.sub, sub));
};

const PEOPLE_BY_SUBS_LIMIT = 40;

/** Name fields for Matrix mention/search resolution. Skips orientation extras. */
export type PersonLabelBySub = {
  id: number;
  sub: string;
  name: string | null;
  surname: string | null;
  nickname: string | null;
  slug: string | null;
  avatarUrl: string | null;
};

export async function findPeopleBySubs(
  { subs }: { subs: readonly string[] },
  { db }: DbConfig,
): Promise<PersonLabelBySub[]> {
  const unique = [
    ...new Set(subs.map((sub) => sub.trim()).filter(Boolean)),
  ].slice(0, PEOPLE_BY_SUBS_LIMIT);
  if (unique.length === 0) return [];
  const rows = await db
    .select({
      id: people.id,
      sub: people.sub,
      name: people.name,
      surname: people.surname,
      nickname: people.nickname,
      slug: people.slug,
      avatarUrl: people.avatarUrl,
    })
    .from(people)
    .where(inArray(people.sub, unique));
  return rows.flatMap((row) =>
    row.sub
      ? [
          {
            id: row.id,
            sub: row.sub,
            name: row.name,
            surname: row.surname,
            nickname: row.nickname,
            slug: row.slug,
            avatarUrl: row.avatarUrl,
          },
        ]
      : [],
  );
}

/** The stored fields a public profile is built from, and nothing else of the row. */
const publicProfileColumns = () => ({
  sub: people.sub,
  slug: people.slug,
  name: people.name,
  surname: people.surname,
  nickname: people.nickname,
  avatarUrl: people.avatarUrl,
});

export type PublicProfileRow = Pick<
  DbPerson,
  'sub' | 'slug' | 'name' | 'surname' | 'nickname' | 'avatarUrl'
>;

const PUBLIC_PROFILES_BATCH = 100;

/**
 * Public profiles by subject, for any number of subjects: one indexed query per 100. The rows of
 * Spaces that act as a person are left out.
 */
export async function findPublicProfilesBySubs(
  { subs }: { subs: readonly string[] },
  { db }: DbConfig,
): Promise<PublicProfileRow[]> {
  const unique = [...new Set(subs)];
  const profiles: PublicProfileRow[] = [];
  for (let at = 0; at < unique.length; at += PUBLIC_PROFILES_BATCH) {
    const batch = unique.slice(at, at + PUBLIC_PROFILES_BATCH);
    profiles.push(
      ...(await db
        .select(publicProfileColumns())
        .from(people)
        .where(and(inArray(people.sub, batch), isHumanPerson()))),
    );
  }
  return profiles;
}
