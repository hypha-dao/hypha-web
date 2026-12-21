import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

type Row = Record<string, unknown> & { id: number };

const { store, privy } = vi.hoisted(() => ({
  store: {
    rows: [] as Row[],
    /** What another request does, once, just before a write. */
    beforeWrite: null as (() => void) | null,
  },
  privy: {
    findPrivyVerifiedEmail: vi.fn(),
    findPrivySmartWalletAddress: vi.fn(),
  },
}));
vi.mock('../../../common/server/privy-verified-email', () => privy);
vi.mock('../../../common/server/privy-smart-wallet', () => privy);
/** The table in memory, with its unique columns. The SQL is in the database test. */
vi.mock('../account-profile-store', () => {
  const lower = (value: unknown) => String(value ?? '').toLowerCase();
  const race = () => {
    const run = store.beforeWrite;
    store.beforeWrite = null;
    run?.();
  };
  return {
    findPersonRowBySub: async (sub: string) =>
      store.rows.find((row) => row.sub === sub) ?? null,
    findPeopleByEmail: async (email: string) =>
      store.rows.filter((row) => lower(row.email) === email),
    findPeopleByWallet: async (address: string) =>
      store.rows.filter(
        (row) =>
          lower(row.address).replace(/^0x/, '') ===
          lower(address).replace(/^0x/, ''),
      ),
    findTakenSlugs: async (slugs: string[]) =>
      new Set(
        store.rows
          .map((row) => row.slug)
          .filter((slug) => slugs.includes(String(slug))),
      ),
    claimPersonWithoutAccount: async ({ id, ...values }: Row) => {
      race();
      const row = store.rows.find((own) => own.id === id && own.sub === null);
      return row ? Object.assign(row, values) : null;
    },
    insertPersonIfFree: async (values: Record<string, unknown>) => {
      race();
      const taken = ['sub', 'email', 'address', 'slug'].some((column) =>
        store.rows.some((row) => row[column] === values[column]),
      );
      if (taken) return null;
      const row = person({ id: 100 + store.rows.length, ...values });
      store.rows.push(row);
      return row;
    },
  };
});

import { createAccountProfile } from '../create-account-profile';

const SUB = 'did:privy:guest';
const EMAIL = 'verified@example.test';
const WALLET = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01';
const OTHER_WALLET = '0x1111111111111111111111111111111111111111';

const person = (over: Partial<Row> = {}): Row => ({
  id: 1,
  sub: null,
  email: null,
  address: null,
  name: null,
  surname: null,
  nickname: null,
  slug: null,
  primaryOrientation: null,
  ...over,
});
const NAMES = { firstName: 'Ada', lastName: 'Example' };
const create = (body: unknown = NAMES) =>
  createAccountProfile({ sub: SUB, body }, { db: {} as never });

beforeEach(() => {
  store.rows = [];
  store.beforeWrite = null;
  vi.resetAllMocks();
  privy.findPrivyVerifiedEmail.mockResolvedValue({ ok: true, email: EMAIL });
  privy.findPrivySmartWalletAddress.mockResolvedValue({
    ok: true,
    address: WALLET,
  });
});

describe('createAccountProfile, new profile', () => {
  it('makes one from the names and the verified account', async () => {
    expect(await create()).toEqual({
      ok: true,
      value: {
        created: true,
        profile: { id: 100, slug: 'ada', nickname: 'Ada', name: 'Ada' },
      },
    });
    expect(store.rows).toEqual([
      person({
        id: 100,
        sub: SUB,
        email: EMAIL,
        address: WALLET,
        name: 'Ada',
        surname: 'Example',
        nickname: 'Ada',
        slug: 'ada',
      }),
    ]);
  });

  it('ignores every other field of the body', async () => {
    await create({
      ...NAMES,
      email: 'sent@example.test',
      sub: 'did:privy:other',
      surname: 'surname-sentinel',
      nickname: 'nickname-sentinel',
      primaryOrientation: 'investor',
    });
    expect(store.rows).toMatchObject([
      {
        email: EMAIL,
        sub: SUB,
        surname: 'Example',
        nickname: 'Ada',
        primaryOrientation: null,
      },
    ]);
  });

  it.each([
    [{}],
    [{ firstName: 'Ada' }],
    [{ firstName: 'Ada', lastName: '  ' }],
    [{ firstName: '  ', lastName: 'Example' }],
    [{ firstName: 7, lastName: 'Example' }],
    [null],
  ])('refuses the body %j', async (body) => {
    expect(await create(body)).toEqual({
      ok: false,
      error: 'invalid_profile',
    });
    expect(store.rows).toEqual([]);
  });

  it('takes the next nickname when the first is taken', async () => {
    store.rows = [person({ sub: 'did:privy:other', slug: 'ada' })];
    expect(await create()).toMatchObject({
      value: { profile: { nickname: 'Ada2', slug: 'ada2' } },
    });
  });

  it('tries another nickname after losing the race for one', async () => {
    store.beforeWrite = () =>
      store.rows.push(person({ sub: 'did:privy:other', slug: 'ada' }));
    expect(await create()).toMatchObject({
      value: { created: true, profile: { slug: 'ada2' } },
    });
  });

  it('answers with the one profile when the same account asks twice at once', async () => {
    store.beforeWrite = () =>
      store.rows.push(
        person({ id: 9, sub: SUB, email: EMAIL, slug: 'ada', name: 'Ada' }),
      );
    expect(await create()).toMatchObject({
      value: { created: false, profile: { id: 9 } },
    });
    expect(store.rows).toHaveLength(1);
  });
});

describe('createAccountProfile, existing profiles', () => {
  it('finds its own profile when another request made it during the lookups', async () => {
    privy.findPrivyVerifiedEmail.mockImplementation(async () => {
      store.rows.push(
        person({ id: 9, sub: SUB, email: EMAIL, address: WALLET, slug: 'ada' }),
      );
      return { ok: true, email: EMAIL };
    });
    expect(await create()).toMatchObject({
      ok: true,
      value: { created: false, profile: { id: 9 } },
    });
  });

  it('keeps the nickname of an attached profile that has no address', async () => {
    store.rows = [person({ email: EMAIL, nickname: 'grace' })];
    await create();
    expect(store.rows).toMatchObject([{ nickname: 'grace', slug: 'grace' }]);
  });

  it('of two profiles with the email, attaches the one that holds the wallet', async () => {
    store.rows = [
      person({ id: 1, email: EMAIL.toUpperCase(), slug: 'one' }),
      person({
        id: 2,
        email: EMAIL,
        slug: 'two',
        address: WALLET.toLowerCase(),
      }),
    ];
    expect(await create()).toMatchObject({ value: { profile: { id: 2 } } });
    expect(store.rows).toMatchObject([
      { sub: null },
      { sub: SUB, address: WALLET },
    ]);
  });

  it('returns the profile of the account unchanged, without asking Privy', async () => {
    const own = person({
      sub: SUB,
      email: 'stored@example.test',
      name: 'Grace',
      surname: 'Hopper',
      slug: 'grace',
    });
    store.rows = [structuredClone(own)];
    for (const body of [NAMES, {}]) {
      expect(await create(body)).toMatchObject({
        ok: true,
        value: { created: false, profile: { name: 'Grace', slug: 'grace' } },
      });
    }
    expect(store.rows).toEqual([own]);
    expect(privy.findPrivyVerifiedEmail).not.toHaveBeenCalled();
  });

  it('refuses an email that belongs to another account, in any case', async () => {
    store.rows = [
      person({ sub: 'did:privy:other', email: EMAIL.toUpperCase() }),
    ];
    // Said before the wallet: waiting for one would not help.
    privy.findPrivySmartWalletAddress.mockResolvedValue({
      ok: true,
      address: null,
    });
    expect(await create()).toEqual({ ok: false, error: 'email_taken' });
    expect(store.rows).toHaveLength(1);
  });

  it('attaches a profile that has the email and no account, filling only what it lacks', async () => {
    store.rows = [
      person({ email: EMAIL, name: 'Grace', nickname: 'grace', slug: 'grace' }),
    ];
    expect(await create()).toMatchObject({
      value: { created: false, profile: { id: 1, name: 'Grace' } },
    });
    expect(store.rows).toMatchObject([
      { sub: SUB, address: WALLET, name: 'Grace', slug: 'grace' },
    ]);
  });

  it('gives a nickname to an attached profile without one', async () => {
    store.rows = [person({ email: EMAIL })];
    await create();
    expect(store.rows).toMatchObject([
      {
        sub: SUB,
        name: 'Ada',
        surname: 'Example',
        nickname: 'Ada',
        slug: 'ada',
      },
    ]);
  });

  it('does not attach a profile that another account just took', async () => {
    store.rows = [person({ email: EMAIL, slug: 'grace' })];
    store.beforeWrite = () => {
      store.rows[0]!.sub = 'did:privy:other';
    };
    expect(await create()).toEqual({ ok: false, error: 'email_taken' });
  });

  it('does not move a profile without an account to another wallet', async () => {
    store.rows = [person({ email: EMAIL, address: OTHER_WALLET })];
    expect(await create()).toEqual({ ok: false, error: 'wallet_mismatch' });
    expect(store.rows).toMatchObject([{ sub: null, address: OTHER_WALLET }]);
  });
});

describe('createAccountProfile, the account', () => {
  it('asks to come back while the wallet is not ready', async () => {
    privy.findPrivySmartWalletAddress.mockResolvedValue({
      ok: true,
      address: null,
    });
    expect(await create()).toEqual({ ok: false, error: 'wallet_not_ready' });
    expect(store.rows).toEqual([]);
  });

  it('refuses a wallet of the browser that is not the linked one', async () => {
    expect(await create({ ...NAMES, address: OTHER_WALLET })).toEqual({
      ok: false,
      error: 'wallet_mismatch',
    });
    expect(
      await create({ ...NAMES, address: WALLET.toLowerCase() }),
    ).toMatchObject({ ok: true });
  });

  it('refuses a wallet that another profile holds', async () => {
    store.rows = [
      person({ sub: 'did:privy:other', address: WALLET.toLowerCase() }),
    ];
    expect(await create()).toEqual({ ok: false, error: 'wallet_taken' });
  });

  it('refuses it too when the profile to attach holds the same wallet without 0x', async () => {
    const bare = person({ id: 1, email: EMAIL, address: WALLET.slice(2) });
    store.rows = [
      structuredClone(bare),
      person({ id: 2, sub: 'did:privy:other', address: WALLET }),
    ];
    expect(await create()).toEqual({ ok: false, error: 'wallet_taken' });
    expect(store.rows[0]).toEqual(bare);

    // Alone, it is attached, with the address in its full form.
    store.rows = [structuredClone(bare)];
    expect(await create()).toMatchObject({ ok: true });
    expect(store.rows).toMatchObject([{ sub: SUB, address: WALLET }]);
  });

  it('refuses an account without a verified email', async () => {
    privy.findPrivyVerifiedEmail.mockResolvedValue({ ok: true, email: null });
    expect(await create()).toEqual({ ok: false, error: 'email_required' });
  });

  it.each(['findPrivyVerifiedEmail', 'findPrivySmartWalletAddress'] as const)(
    'says when Privy does not answer (%s)',
    async (lookup) => {
      privy[lookup].mockResolvedValue({ ok: false, reason: 'timeout' });
      expect(await create()).toEqual({
        ok: false,
        error: 'account_lookup_failed',
      });
      expect(store.rows).toEqual([]);
    },
  );
});
