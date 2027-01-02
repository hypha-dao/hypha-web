import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  findPersonById,
  findPersonBySlug,
  findPersonBySub,
  findSelf,
} from '../queries';
import {
  ADA,
  CREATED_AT,
  UPDATED_AT,
  fakeDatabase,
  isCombinedPersonSelect,
  isNetworkOfferRead,
  isOrientationRead,
  isPersonRowSelect,
  peopleDatabase,
  type StoredPerson,
} from './person-fake-database';

/** What the three separate reads returned for `ADA` before they became one. */
const ADA_PERSON = {
  id: ADA.id,
  name: 'Ada',
  surname: undefined,
  email: 'ada@example.test',
  slug: 'ada',
  sub: undefined,
  avatarUrl: undefined,
  leadImageUrl: undefined,
  description: 'Builds engines.',
  location: undefined,
  nickname: 'countess',
  address: undefined,
  preferredCurrency: undefined,
  primaryOrientation: 'builder',
  networkOffer: 'I can review designs.',
  links: [],
  createdAt: new Date(`${CREATED_AT.replace(' ', 'T')}Z`),
  updatedAt: new Date(`${UPDATED_AT.replace(' ', 'T')}Z`),
};

describe('one person is read in one query', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('reads the row and both later columns in a single query', async () => {
    const { db, queries } = peopleDatabase([ADA]);

    const person = await findPersonBySub({ sub: ADA.sub! }, { db });

    expect(person).toEqual(ADA_PERSON);
    expect(queries).toHaveLength(1);
    expect(isCombinedPersonSelect(queries[0]!.sql)).toBe(true);
    expect(queries[0]!.sql).toContain('network_offer');
    expect(queries[0]!.sql).toContain('where "people"."sub" = $1 limit $2');
    expect(queries[0]!.params).toEqual([ADA.sub, 1]);
  });

  it('returns the same person as the three separate reads did', async () => {
    const single = peopleDatabase([ADA]);
    // A database without either column only answers the old reads.
    const legacyStore: StoredPerson = {
      ...ADA,
      primaryOrientation: null,
      networkOffer: null,
    };
    const legacy = peopleDatabase([legacyStore], {
      lacks: ['primary_orientation', 'network_offer'],
    });

    const person = await findPersonById({ id: ADA.id }, { db: single.db });
    const before = await findPersonById({ id: ADA.id }, { db: legacy.db });

    expect(person).toEqual(ADA_PERSON);
    // Without the columns: no orientation, and an offer that is unknown, not empty.
    expect(before).toEqual({
      ...ADA_PERSON,
      primaryOrientation: null,
      networkOffer: undefined,
    });
    expect(single.queries).toHaveLength(1);
  });

  it('returns null in one query when nobody matches', async () => {
    const { db, queries } = peopleDatabase([ADA]);

    await expect(
      findPersonBySub({ sub: 'did:privy:nobody-sentinel' }, { db }),
    ).resolves.toBeNull();
    await expect(
      findPersonBySlug({ slug: 'nobody-sentinel' }, { db }),
    ).resolves.toBeNull();
    expect(queries).toHaveLength(2);
  });

  it.each([
    ['an empty offer', '   ', null],
    ['no offer', null, null],
    ['an offer with spaces around it', ' hello ', 'hello'],
  ])('stores %s as before', async (_label, stored, expected) => {
    const { db } = peopleDatabase([{ ...ADA, networkOffer: stored }]);
    const person = await findPersonById({ id: ADA.id }, { db });
    expect(person?.networkOffer).toBe(expected);
  });

  it.each([
    ['member', 'member'],
    ['investor', 'investor'],
    ['something-else', null],
    [null, null],
  ])('reads orientation %s as %s', async (stored, expected) => {
    const { db } = peopleDatabase([{ ...ADA, primaryOrientation: stored }]);
    const person = await findPersonById({ id: ADA.id }, { db });
    expect(person?.primaryOrientation).toBe(expected);
  });

  it('falls back to the separate reads when network_offer is not there yet', async () => {
    const { db, queries } = peopleDatabase([ADA], { lacks: ['network_offer'] });

    const person = await findPersonBySub({ sub: ADA.sub! }, { db });

    expect(person).toEqual({ ...ADA_PERSON, networkOffer: undefined });
    expect(queries.map((query) => query.sql).map(kind)).toEqual([
      'combined',
      'row',
      'orientation',
      'offer',
    ]);
  });

  it('falls back to the separate reads when primary_orientation is not there yet', async () => {
    const { db, queries } = peopleDatabase([ADA], {
      lacks: ['primary_orientation'],
    });

    const person = await findPersonBySub({ sub: ADA.sub! }, { db });

    expect(person).toEqual({ ...ADA_PERSON, primaryOrientation: null });
    expect(queries.map((query) => query.sql).map(kind)).toEqual([
      'combined',
      'row',
      'orientation',
      'offer',
    ]);
  });

  it('returns null from the fallback when nobody matches', async () => {
    const { db, queries } = peopleDatabase([ADA], { lacks: ['network_offer'] });

    await expect(
      findPersonBySub({ sub: 'did:privy:nobody-sentinel' }, { db }),
    ).resolves.toBeNull();
    expect(queries.map((query) => query.sql).map(kind)).toEqual([
      'combined',
      'row',
    ]);
  });

  it('throws any other database failure without a second query', async () => {
    const failure = new Error('connection refused sentinel');
    const { db, queries } = fakeDatabase(() => {
      throw failure;
    });

    const error = await findPersonBySub({ sub: ADA.sub! }, { db }).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(causes(error)).toContain(failure);
    expect(queries).toHaveLength(1);
  });

  it('rejects a row without a slug, as before', async () => {
    const { db } = peopleDatabase([{ ...ADA, slug: null }]);
    await expect(findPersonById({ id: ADA.id }, { db })).rejects.toThrow(
      'Person must have a slug',
    );
  });
});

describe('findSelf', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('reads the caller in one query, by the session of the connection', async () => {
    const { db, queries } = peopleDatabase([ADA]);

    const person = await findSelf({ db });

    expect(person).toEqual(ADA_PERSON);
    expect(queries).toHaveLength(1);
    expect(queries[0]!.sql).toContain('where sub = auth.user_id() limit $1');
  });

  it('returns null when the connection has no person', async () => {
    const { db, queries } = peopleDatabase([]);
    await expect(findSelf({ db })).resolves.toBeNull();
    expect(queries).toHaveLength(1);
  });

  it('wraps a failed read as before', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = new Error('rls refused sentinel');
    const { db } = fakeDatabase(() => {
      throw failure;
    });

    const error = await findSelf({ db }).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Error finding authenticated user');
    expect(causes(error)).toContain(failure);
    expect(console.error).toHaveBeenCalledWith(
      'Error finding authenticated user:',
      expect.anything(),
    );
  });
});

function kind(sql: string) {
  if (isCombinedPersonSelect(sql)) return 'combined';
  if (isPersonRowSelect(sql)) return 'row';
  if (isOrientationRead(sql)) return 'orientation';
  if (isNetworkOfferRead(sql)) return 'offer';
  return 'other';
}

/** The error and everything it was caused by. */
function causes(error: unknown): unknown[] {
  const chain: unknown[] = [];
  let current = error;
  while (current && !chain.includes(current)) {
    chain.push(current);
    current = (current as { cause?: unknown }).cause;
  }
  return chain;
}
