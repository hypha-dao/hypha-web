import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { getMemberHomeFeed } from '../member-home-feed';
import { getMemberIntelligence } from '../member-intelligence';
import { findPersonById } from '../queries';
import {
  ADA,
  isFeedPersonRead,
  isOrientationRead,
  isPersonRowSelect,
  peopleDatabase,
} from './person-fake-database';

const NOW = new Date('2026-11-15T12:00:00.000Z');
const WINDOW = {
  callsFrom: new Date('2026-11-15T00:00:00.000Z'),
  callsTo: new Date('2026-11-22T00:00:00.000Z'),
  now: NOW,
};

/** A database holding Ada (no wallet, so nothing is read from the chain) and nothing else. */
const database = () => peopleDatabase([ADA]);

/** The person as `resolveMemberCaller` hands it on: read from this database by the people queries. */
async function resolvedAda() {
  const person = await findPersonById({ id: ADA.id }, peopleDatabase([ADA]));
  if (!person) throw new Error('Ada was not found');
  return { ...person, sub: ADA.sub! };
}

describe('getMemberIntelligence and the person its caller already read', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not read the person again when the caller passes them', async () => {
    const { db, queries } = database();

    const home = await getMemberIntelligence(
      { personId: ADA.id, person: await resolvedAda(), scope: 'shell' },
      { db },
    );

    expect(home?.person).toMatchObject({ id: ADA.id, slug: 'ada' });
    expect(queries.length).toBeGreaterThan(0);
    expect(queries.filter((query) => isPersonRowSelect(query.sql))).toEqual([]);
    expect(queries.filter((query) => isOrientationRead(query.sql))).toEqual([]);
  });

  it('still reads the person when nobody is passed', async () => {
    const { db, queries } = database();

    const home = await getMemberIntelligence(
      { personId: ADA.id, scope: 'shell' },
      { db },
    );

    expect(home?.person).toMatchObject({ id: ADA.id, slug: 'ada' });
    const rowReads = queries.filter((query) => isPersonRowSelect(query.sql));
    expect(rowReads).toHaveLength(1);
    expect(rowReads[0]!.params).toEqual([ADA.id, 1]);
    expect(
      queries.filter((query) => isOrientationRead(query.sql)),
    ).toHaveLength(1);
  });

  it('returns the same answer either way, nulls included', async () => {
    const fetched = await getMemberIntelligence(
      { personId: ADA.id, scope: 'shell' },
      { db: database().db },
    );
    const passed = await getMemberIntelligence(
      { personId: ADA.id, person: await resolvedAda(), scope: 'shell' },
      { db: database().db },
    );

    expect(fetched).not.toBeNull();
    expect(passed).toEqual(fetched);
    // A stored null stays null in the response, not a missing key.
    expect(JSON.stringify(passed)).toBe(JSON.stringify(fetched));
    expect(passed?.person).toEqual({
      id: ADA.id,
      slug: 'ada',
      name: 'Ada',
      surname: null,
      nickname: 'countess',
      avatarUrl: null,
      description: 'Builds engines.',
      address: null,
      preferredCurrency: null,
      primaryOrientation: 'builder',
      location: null,
    });
    expect(passed?.wallet).toEqual({ address: null, preferredCurrency: null });
  });

  it('reads the person itself when the one passed is somebody else', async () => {
    const { db, queries } = database();
    const other = { ...(await resolvedAda()), id: 123_456_789 };

    const home = await getMemberIntelligence(
      { personId: ADA.id, person: other, scope: 'shell' },
      { db },
    );

    expect(home?.person.id).toBe(ADA.id);
    expect(
      queries.filter((query) => isPersonRowSelect(query.sql)),
    ).toHaveLength(1);
  });

  it('reads the orientation when the person passed does not carry one', async () => {
    const { db, queries } = database();
    const withoutOrientation = await resolvedAda();
    delete withoutOrientation.primaryOrientation;

    const home = await getMemberIntelligence(
      { personId: ADA.id, person: withoutOrientation, scope: 'shell' },
      { db },
    );

    expect(home?.person.primaryOrientation).toBe('builder');
    expect(queries.filter((query) => isPersonRowSelect(query.sql))).toEqual([]);
    expect(
      queries.filter((query) => isOrientationRead(query.sql)),
    ).toHaveLength(1);
  });

  it('is null when nobody has this id and nobody is passed', async () => {
    const { db } = peopleDatabase([]);
    await expect(
      getMemberIntelligence({ personId: ADA.id, scope: 'shell' }, { db }),
    ).resolves.toBeNull();
  });
});

describe('getMemberHomeFeed and the person its caller already read', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not read the person again when the caller passes them', async () => {
    const { db, queries } = database();

    const feed = await getMemberHomeFeed(
      { personId: ADA.id, person: await resolvedAda(), ...WINDOW },
      { db },
    );

    expect(feed?.person).toEqual({
      id: ADA.id,
      slug: 'ada',
      name: 'Ada',
      nickname: 'countess',
    });
    expect(queries.length).toBeGreaterThan(0);
    expect(queries.filter((query) => isFeedPersonRead(query.sql))).toEqual([]);
    expect(queries.filter((query) => isPersonRowSelect(query.sql))).toEqual([]);
  });

  it('still reads the person when nobody is passed', async () => {
    const { db, queries } = database();

    const feed = await getMemberHomeFeed(
      { personId: ADA.id, ...WINDOW },
      { db },
    );

    expect(feed?.person).toMatchObject({ id: ADA.id, slug: 'ada' });
    const reads = queries.filter((query) => isFeedPersonRead(query.sql));
    expect(reads).toHaveLength(1);
    expect(reads[0]!.params).toEqual([ADA.id, 1]);
    // It is the first thing the feed asks.
    expect(queries[0]).toBe(reads[0]);
  });

  it('returns the same answer either way, nulls included', async () => {
    const silent = { ...ADA, name: null, nickname: null };
    const stored = await findPersonById(
      { id: ADA.id },
      peopleDatabase([silent]),
    );

    const fetched = await getMemberHomeFeed(
      { personId: ADA.id, ...WINDOW },
      { db: peopleDatabase([silent]).db },
    );
    const passed = await getMemberHomeFeed(
      { personId: ADA.id, person: stored, ...WINDOW },
      { db: peopleDatabase([silent]).db },
    );

    expect(fetched).not.toBeNull();
    expect(passed).toEqual(fetched);
    expect(JSON.stringify(passed)).toBe(JSON.stringify(fetched));
    // A stored null stays null in the response, not a missing key.
    expect(passed?.person).toEqual({
      id: ADA.id,
      slug: 'ada',
      name: null,
      nickname: null,
    });
  });

  it('reads the person itself when the one passed is somebody else', async () => {
    const { db, queries } = database();
    const other = { ...(await resolvedAda()), id: 123_456_789 };

    const feed = await getMemberHomeFeed(
      { personId: ADA.id, person: other, ...WINDOW },
      { db },
    );

    expect(feed?.person.id).toBe(ADA.id);
    expect(queries.filter((query) => isFeedPersonRead(query.sql))).toHaveLength(
      1,
    );
  });

  it('is null when nobody has this id and nobody is passed', async () => {
    const { db, queries } = peopleDatabase([]);

    await expect(
      getMemberHomeFeed({ personId: ADA.id, ...WINDOW }, { db }),
    ).resolves.toBeNull();
    expect(queries).toHaveLength(1);
  });
});
