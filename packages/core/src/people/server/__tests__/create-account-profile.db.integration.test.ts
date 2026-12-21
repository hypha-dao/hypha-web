import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

/**
 * The profile step on a real Postgres (#3087): the unique columns decide the races, so the unit
 * tests cannot check them.
 *
 * Runs only when RSVP_TEST_DATABASE_URL is set: a throwaway database that has run the
 * migrations, never a shared, preview or production one. It removes its own people (accounts
 * prefixed `profile-test-`).
 */
vi.mock('server-only', () => ({}));
const walletOf = (sub: string) =>
  `0x${Buffer.from(sub).toString('hex').padEnd(40, '0').slice(-40)}`;
vi.mock('../../../common/server/privy-verified-email', () => ({
  findPrivyVerifiedEmail: async (sub: string) => ({
    ok: true,
    email: `${sub}@verified.example.test`,
  }),
}));
vi.mock('../../../common/server/privy-smart-wallet', () => ({
  findPrivySmartWalletAddress: async (sub: string) => ({
    ok: true,
    address: walletOf(sub),
  }),
}));
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

import {
  claimPersonWithoutAccount,
  findPeopleByWallet,
} from '../account-profile-store';
import { createAccountProfile } from '../create-account-profile';

const TEST_DB_URL = process.env.RSVP_TEST_DATABASE_URL;

describe.skipIf(!TEST_DB_URL)('createAccountProfile (database)', () => {
  let pool: Pool;
  let ctx: { db: never };

  const cleanUp = () =>
    pool.query(
      `DELETE FROM people WHERE sub LIKE 'profile-test-%' OR email ILIKE 'profile-test-%'`,
    );
  const create = async (name: string, firstName = 'Testperson') => {
    const result = await createAccountProfile(
      { sub: `profile-test-${name}`, body: { firstName, lastName: 'Example' } },
      ctx,
    );
    if (!result.ok) throw new Error(result.error);
    return result.value;
  };
  const rows = async () =>
    (
      await pool.query(
        `SELECT * FROM people WHERE sub LIKE 'profile-test-%' ORDER BY id`,
      )
    ).rows;

  beforeAll(() => {
    pool = new Pool({ connectionString: TEST_DB_URL });
    ctx = { db: drizzle(pool) as never };
  });
  beforeEach(async () => {
    await cleanUp();
  });
  afterAll(async () => {
    await cleanUp();
    await pool.end();
  });

  it('leaves one profile when the same account asks many times at once', async () => {
    const all = await Promise.all(
      Array.from({ length: 6 }, () => create('one')),
    );
    expect(all.filter((value) => value.created)).toHaveLength(1);
    expect(new Set(all.map((value) => value.profile.id)).size).toBe(1);
    expect(await rows()).toMatchObject([
      {
        sub: 'profile-test-one',
        email: 'profile-test-one@verified.example.test',
        name: 'Testperson',
        surname: 'Example',
        primary_orientation: null,
      },
    ]);
  });

  it('gives accounts with the same name different nicknames at once', async () => {
    await Promise.all(['a', 'b', 'c', 'd'].map((name) => create(name)));
    const slugs = (await rows()).map((row) => row.slug);
    expect(new Set(slugs).size).toBe(4);
  });

  it('says that an attach lost a unique value, instead of failing', async () => {
    await create('holder', 'Holder');
    const [holder] = await rows();
    const { rows: added } = await pool.query(
      `INSERT INTO people (sub, email) VALUES (NULL, 'profile-test-null') RETURNING id`,
    );
    const claim = (slug: string) =>
      claimPersonWithoutAccount(
        {
          id: added[0].id,
          sub: 'profile-test-claim',
          address: walletOf('profile-test-claim'),
          name: 'Test',
          surname: 'Test',
          nickname: slug,
          slug,
        },
        ctx,
      );
    expect(await claim(holder.slug)).toBeNull();
    expect(await claim('profile-test-free')).toMatchObject({
      slug: 'profile-test-free',
    });
  });

  it('finds both forms of a wallet, with and without 0x', async () => {
    const wallet = walletOf('profile-test-twice');
    await pool.query(
      `INSERT INTO people (sub, web3_address)
       VALUES ('profile-test-x', $1), ('profile-test-y', $2)`,
      [wallet, wallet.slice(2).toUpperCase()],
    );
    const found = await findPeopleByWallet(wallet, ctx);
    expect(found.map((person) => person.sub)).toEqual([
      'profile-test-x',
      'profile-test-y',
    ]);
  });

  it('attaches a stored profile without an account, once', async () => {
    await pool.query(
      `INSERT INTO people (sub, slug, name, surname, nickname, email)
       VALUES (NULL, 'profile-test-old', 'Grace', 'Test', 'profile-test-old',
         'Profile-Test-Old@verified.example.test')`,
    );
    const all = await Promise.all([create('old'), create('old')]);
    expect(all.map((value) => value.created)).toEqual([false, false]);
    expect(await rows()).toMatchObject([
      {
        name: 'Grace',
        surname: 'Test',
        slug: 'profile-test-old',
        web3_address: walletOf('profile-test-old'),
      },
    ]);
  });
});
