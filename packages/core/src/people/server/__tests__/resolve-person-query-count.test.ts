import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const state = vi.hoisted(() => ({
  serviceDb: undefined as unknown,
  authDb: undefined as unknown,
  verifyPrivyAuthToken: vi.fn(),
  getDb: vi.fn(),
}));

vi.mock('../../../common/server/verify-privy-auth-token', () => ({
  verifyPrivyAuthToken: state.verifyPrivyAuthToken,
}));
vi.mock('../../../common/server/get-db', () => ({ getDb: state.getDb }));
vi.mock('@hypha-platform/storage-postgres', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('@hypha-platform/storage-postgres')
  >();
  return {
    ...original,
    get db() {
      return state.serviceDb;
    },
  };
});

import {
  resolveMemberCaller,
  resolvePersonFromAuthToken,
} from '../resolve-person-from-auth-token';
import {
  requireSignedInPerson,
  SignedInPersonRequiredError,
} from '../require-signed-in-person';
import {
  ADA,
  fakeDatabase,
  isCombinedPersonSelect,
  peopleDatabase,
  readsPeopleRow,
  type SentQuery,
} from './person-fake-database';

const TOKEN = 'token-sentinel';
const VERIFIED = { ok: true, userId: ADA.sub! };

let service: { db: never; queries: SentQuery[] };
let authed: { db: never; queries: SentQuery[] };

function databases(
  serviceDb: { db: never; queries: SentQuery[] },
  authDb: { db: never; queries: SentQuery[] },
) {
  service = serviceDb;
  authed = authDb;
  state.serviceDb = serviceDb.db;
  state.authDb = authDb.db;
  state.getDb.mockImplementation(() => authDb.db);
}

const peopleReads = (queries: SentQuery[]) =>
  queries.filter((query) => readsPeopleRow(query.sql));

describe('the signed-in person costs one people query', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    databases(peopleDatabase([ADA]), peopleDatabase([ADA]));
    state.verifyPrivyAuthToken.mockResolvedValue(VERIFIED);
  });

  it('resolvePersonFromAuthToken reads the person once, on the service database', async () => {
    const person = await resolvePersonFromAuthToken(TOKEN);

    expect(person).toMatchObject({
      id: ADA.id,
      slug: 'ada',
      sub: ADA.sub,
      primaryOrientation: 'builder',
      networkOffer: 'I can review designs.',
    });
    expect(state.verifyPrivyAuthToken).toHaveBeenCalledOnce();
    expect(service.queries).toHaveLength(1);
    expect(isCombinedPersonSelect(service.queries[0]!.sql)).toBe(true);
    expect(service.queries[0]!.params).toEqual([ADA.sub, 1]);
    expect(state.getDb).not.toHaveBeenCalled();
    expect(authed.queries).toHaveLength(0);
  });

  it('resolveMemberCaller reads the person once and returns the service database', async () => {
    const caller = await resolveMemberCaller(TOKEN);

    expect(caller?.person).toMatchObject({ id: ADA.id, sub: ADA.sub });
    expect(caller?.db).toBe(service.db);
    expect(service.queries).toHaveLength(1);
    expect(peopleReads(service.queries)).toHaveLength(1);
    expect(authed.queries).toHaveLength(0);
  });

  it('requireSignedInPerson reads the person once, on the database it is given', async () => {
    const own = peopleDatabase([ADA]);

    const person = await requireSignedInPerson(TOKEN, { db: own.db });

    expect(person).toMatchObject({ id: ADA.id, slug: 'ada' });
    // The domain person carries no account id (#790).
    expect(person.sub).toBeUndefined();
    expect(own.queries).toHaveLength(1);
    expect(service.queries).toHaveLength(0);
  });
});

describe('every other branch answers as before', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    databases(peopleDatabase([ADA]), peopleDatabase([ADA]));
    state.verifyPrivyAuthToken.mockResolvedValue(VERIFIED);
  });

  it.each([undefined, '', '   '])(
    'a missing token (%j) is nobody, with no verification and no query',
    async (token) => {
      await expect(resolvePersonFromAuthToken(token)).resolves.toBeNull();
      await expect(resolveMemberCaller(token)).resolves.toBeNull();
      expect(state.verifyPrivyAuthToken).not.toHaveBeenCalled();
      expect(service.queries).toHaveLength(0);
      expect(authed.queries).toHaveLength(0);
    },
  );

  it('an unverified token skips the service lookup and asks the authenticated connection', async () => {
    state.verifyPrivyAuthToken.mockResolvedValue({ ok: false, reason: 'bad' });

    const person = await resolvePersonFromAuthToken(TOKEN);
    const caller = await resolveMemberCaller(TOKEN);

    // No verified id to put back on the person.
    expect(person).toMatchObject({ id: ADA.id, slug: 'ada' });
    expect(person?.sub).toBeUndefined();
    expect(caller?.person.sub).toBeUndefined();
    expect(caller?.db).toBe(authed.db);
    expect(state.getDb).toHaveBeenCalledWith({ authToken: TOKEN });
    expect(service.queries).toHaveLength(0);
    // One query per resolution, by the session of the connection.
    expect(authed.queries).toHaveLength(2);
    for (const query of authed.queries) {
      expect(query.sql).toContain('where sub = auth.user_id()');
    }
  });

  it('a verified account with no service row falls back to the authenticated connection', async () => {
    databases(peopleDatabase([]), peopleDatabase([ADA]));

    const person = await resolvePersonFromAuthToken(TOKEN);
    expect(person).toMatchObject({ id: ADA.id, sub: ADA.sub });
    expect(service.queries).toHaveLength(1);
    expect(authed.queries).toHaveLength(1);

    const caller = await resolveMemberCaller(TOKEN);
    expect(caller?.person).toMatchObject({ id: ADA.id, sub: ADA.sub });
    expect(caller?.db).toBe(authed.db);
  });

  it('nobody on either database is null', async () => {
    databases(peopleDatabase([]), peopleDatabase([]));

    await expect(resolvePersonFromAuthToken(TOKEN)).resolves.toBeNull();
    await expect(resolveMemberCaller(TOKEN)).resolves.toBeNull();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('a failing authenticated connection is null, and logged', async () => {
    const broken = fakeDatabase(() => {
      throw new Error('rls refused sentinel');
    });
    databases(peopleDatabase([]), broken);

    await expect(resolvePersonFromAuthToken(TOKEN)).resolves.toBeNull();
    expect(console.error).toHaveBeenCalledWith(
      '[resolvePersonFromAuthToken] findSelf fallback failed',
      expect.objectContaining({ message: 'Error finding authenticated user' }),
    );

    await expect(resolveMemberCaller(TOKEN)).resolves.toBeNull();
    expect(console.error).toHaveBeenCalledWith(
      '[resolveMemberCaller] findSelf fallback failed',
      'Error finding authenticated user',
    );
  });

  it('a failing service database throws from resolvePersonFromAuthToken', async () => {
    const failure = new Error('service down sentinel');
    databases(
      fakeDatabase(() => {
        throw failure;
      }),
      peopleDatabase([ADA]),
    );

    const error = await resolvePersonFromAuthToken(TOKEN).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(Error);
    expect(authed.queries).toHaveLength(0);
  });

  it('a failing service database sends resolveMemberCaller to the authenticated connection', async () => {
    databases(
      fakeDatabase(() => {
        throw new Error('service down sentinel');
      }),
      peopleDatabase([ADA]),
    );

    const caller = await resolveMemberCaller(TOKEN);

    expect(caller?.db).toBe(authed.db);
    expect(caller?.person).toMatchObject({ id: ADA.id, sub: ADA.sub });
    expect(console.error).toHaveBeenCalledWith(
      '[resolveMemberCaller] service lookup failed',
      expect.any(String),
    );
  });

  it('requireSignedInPerson rejects a missing or unverified session before any query', async () => {
    const own = peopleDatabase([ADA]);

    await expect(
      requireSignedInPerson(undefined, { db: own.db }),
    ).rejects.toMatchObject({ reason: 'no_session' });
    state.verifyPrivyAuthToken.mockResolvedValue({ ok: false, reason: 'bad' });
    await expect(
      requireSignedInPerson(TOKEN, { db: own.db }),
    ).rejects.toMatchObject({ reason: 'no_session' });
    expect(own.queries).toHaveLength(0);
  });

  it('requireSignedInPerson rejects an account without a profile after one query', async () => {
    const own = peopleDatabase([]);

    const error = await requireSignedInPerson(TOKEN, { db: own.db }).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(SignedInPersonRequiredError);
    expect((error as SignedInPersonRequiredError).reason).toBe('no_profile');
    expect(own.queries).toHaveLength(1);
  });

  it('a database without the later columns still resolves the person', async () => {
    databases(
      peopleDatabase([ADA], { lacks: ['network_offer'] }),
      peopleDatabase([ADA]),
    );

    const person = await resolvePersonFromAuthToken(TOKEN);

    expect(person).toMatchObject({
      id: ADA.id,
      sub: ADA.sub,
      primaryOrientation: 'builder',
    });
    expect(person?.networkOffer).toBeUndefined();
    expect(authed.queries).toHaveLength(0);
  });
});
