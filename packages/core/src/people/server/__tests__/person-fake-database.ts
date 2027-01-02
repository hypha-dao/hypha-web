import { drizzle } from 'drizzle-orm/pg-proxy';

export type SentQuery = { sql: string; params: unknown[]; method: string };

/** The three shapes of query that read one `people` row. */
export const isPersonRowSelect = (sql: string) =>
  /^select "id", "sub", "slug".* from "people" where /.test(sql);
export const isCombinedPersonSelect = (sql: string) =>
  isPersonRowSelect(sql) && sql.includes('primary_orientation');
export const isOrientationRead = (sql: string) =>
  sql.startsWith('select primary_orientation from people');
export const isNetworkOfferRead = (sql: string) =>
  sql.startsWith('select network_offer from people');
/** The member home feed's own read of the person: five columns, by id. */
export const isFeedPersonRead = (sql: string) =>
  sql ===
  'select "id", "slug", "name", "nickname", "web3_address" from "people" where "people"."id" = $1 limit $2';
export const readsPeopleRow = (sql: string) =>
  isPersonRowSelect(sql) ||
  isFeedPersonRead(sql) ||
  isOrientationRead(sql) ||
  isNetworkOfferRead(sql);

/**
 * A database that answers each query from its SQL and keeps what was sent. A `select` is
 * answered with rows as arrays in the order of the selected columns, a raw `execute` with
 * rows as objects, as the driver returns them. The answer may throw.
 */
export function fakeDatabase(answer: (query: SentQuery) => unknown[]) {
  const queries: SentQuery[] = [];
  const db = drizzle(async (sql, params, method) => {
    const query = { sql, params, method };
    queries.push(query);
    return { rows: answer(query) };
  });
  return { db: db as never, queries };
}

export const CREATED_AT = '2026-01-01 00:00:00';
export const UPDATED_AT = '2026-01-02 00:00:00';

export type StoredPerson = {
  id: number;
  sub: string | null;
  slug: string | null;
  avatarUrl: string | null;
  description: string | null;
  email: string | null;
  location: string | null;
  name: string | null;
  surname: string | null;
  nickname: string | null;
  address: string | null;
  leadImageUrl: string | null;
  preferredCurrency: string | null;
  links: string[];
  primaryOrientation: string | null;
  networkOffer: string | null;
};

export const ADA: StoredPerson = {
  id: 987_654_321,
  sub: 'did:privy:ada-sentinel',
  slug: 'ada',
  avatarUrl: null,
  description: 'Builds engines.',
  email: 'ada@example.test',
  location: null,
  name: 'Ada',
  surname: null,
  nickname: 'countess',
  address: null,
  leadImageUrl: null,
  preferredCurrency: null,
  links: [],
  primaryOrientation: 'builder',
  networkOffer: '  I can review designs.  ',
};

/** The row as the driver returns it for `personColumns()`, in that order. */
export const baseRow = (person: StoredPerson) => [
  person.id,
  person.sub,
  person.slug,
  person.avatarUrl,
  person.description,
  person.email,
  person.location,
  person.name,
  person.surname,
  person.nickname,
  CREATED_AT,
  UPDATED_AT,
  person.address,
  person.leadImageUrl,
  person.preferredCurrency,
  person.links,
];

/** The row of the single query: the base columns, then the two later ones. */
export const combinedRow = (person: StoredPerson) => [
  ...baseRow(person),
  person.primaryOrientation,
  person.networkOffer,
];

export function missingColumn(column: string) {
  return Object.assign(new Error(`column "${column}" does not exist`), {
    code: '42703',
  });
}

/**
 * A database holding these people. `lacks` names the later columns it does not have yet:
 * any query that names one of them fails as Postgres does.
 */
export function peopleDatabase(
  stored: StoredPerson[],
  {
    lacks = [],
  }: { lacks?: Array<'primary_orientation' | 'network_offer'> } = {},
) {
  return fakeDatabase(({ sql, params }) => {
    for (const column of lacks) {
      if (sql.includes(column)) throw missingColumn(column);
    }
    if (isPersonRowSelect(sql)) {
      const key = params[0];
      const person = stored.find(
        (candidate) =>
          candidate.id === key ||
          candidate.sub === key ||
          candidate.slug === key ||
          // `findSelf` sends no value: the database knows the caller.
          sql.includes('auth.user_id()'),
      );
      if (!person) return [];
      return [
        isCombinedPersonSelect(sql) ? combinedRow(person) : baseRow(person),
      ];
    }
    const person = stored.find((candidate) => candidate.id === params[0]);
    if (isFeedPersonRead(sql)) {
      return person
        ? [
            [
              person.id,
              person.slug,
              person.name,
              person.nickname,
              person.address,
            ],
          ]
        : [];
    }
    if (isOrientationRead(sql)) {
      return person ? [{ primary_orientation: person.primaryOrientation }] : [];
    }
    if (isNetworkOfferRead(sql)) {
      return person ? [{ network_offer: person.networkOffer }] : [];
    }
    return [];
  });
}
