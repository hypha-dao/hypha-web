import { randomUUID } from 'node:crypto';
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
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';

/**
 * The claim / save / release conditions of the bank confirmation (#2288, #2903) on a real
 * Postgres: they are `WHERE` clauses, so the unit tests, which fake the database, cannot check
 * them.
 *
 * Runs only when BANK_CLAIM_TEST_DATABASE_URL is set: a throwaway database of its own, never a
 * shared, preview or production one. It drops and re-creates `bank_customers` (without the
 * foreign keys), so the database is left with that reduced table.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const TEST_DB_URL = process.env.BANK_CLAIM_TEST_DATABASE_URL;

describe.skipIf(!TEST_DB_URL)('bank confirmation claim (database)', () => {
  let pool: Pool;
  let db: NodePgDatabase;
  let mutations: typeof import('../mutations');

  beforeAll(async () => {
    mutations = await import('../mutations');
    pool = new Pool({ connectionString: TEST_DB_URL });
    db = drizzle(pool);
    await pool.query(`
      DROP TABLE IF EXISTS bank_customers;
      CREATE TABLE bank_customers (
        id serial PRIMARY KEY,
        space_id integer,
        person_id integer,
        entity_type text NOT NULL,
        provider text NOT NULL,
        provider_customer_id text,
        provider_kyc_link_id text,
        jwt_nonce uuid,
        requested_rails jsonb NOT NULL DEFAULT '[]',
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX bank_customers_jwt_nonce_unique
        ON bank_customers (jwt_nonce);
    `);
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE bank_customers RESTART IDENTITY');
  });

  const ctx = () => ({ db: db as never });

  async function pendingRow(nonce: string): Promise<number> {
    const { rows } = await pool.query(
      `INSERT INTO bank_customers (space_id, entity_type, provider, jwt_nonce)
       VALUES (1, 'business', 'bridge', $1) RETURNING id`,
      [nonce],
    );
    return rows[0].id;
  }

  async function read(id: number) {
    const { rows } = await pool.query(
      'SELECT jwt_nonce, provider_customer_id FROM bank_customers WHERE id = $1',
      [id],
    );
    return rows[0];
  }

  const claim = (id: number, expectedNonce: string, claimId: string) =>
    mutations.claimBankCustomerForConfirmation(
      { id, expectedNonce, claimId },
      ctx(),
    );
  const finalize = (id: number, claimId: string, providerCustomerId: string) =>
    mutations.finalizeClaimedBankCustomer(
      { id, claimId, providerCustomerId, requestedRails: ['eur'] },
      ctx(),
    );
  const release = (id: number, claimId: string, restoreNonce: string) =>
    mutations.releaseBankCustomerClaim({ id, claimId, restoreNonce }, ctx());
  const resend = (id: number, jwtNonce: string) =>
    mutations.updateBankCustomer({ id, jwtNonce }, ctx());

  it('saves the customer and clears the nonce', async () => {
    const [link, claimId] = [randomUUID(), randomUUID()];
    const id = await pendingRow(link);

    expect(await claim(id, link, claimId)).not.toBeNull();
    expect(await finalize(id, claimId, 'cust_a')).not.toBeNull();
    expect(await read(id)).toEqual({
      jwt_nonce: null,
      provider_customer_id: 'cust_a',
    });
  });

  it('refuses a second claim of the same link', async () => {
    const link = randomUUID();
    const id = await pendingRow(link);

    expect(await claim(id, link, randomUUID())).not.toBeNull();
    expect(await claim(id, link, randomUUID())).toBeNull();
  });

  it('refuses the older claim once a resent link is claimed, and saves the newer one', async () => {
    const [linkA, linkB, claimA, claimB] = [
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ];
    const id = await pendingRow(linkA);
    await claim(id, linkA, claimA);
    await resend(id, linkB);
    await claim(id, linkB, claimB);

    expect(await finalize(id, claimA, 'cust_a')).toBeNull();
    expect(await finalize(id, claimB, 'cust_b')).not.toBeNull();
    expect((await read(id)).provider_customer_id).toBe('cust_b');
  });

  it("does not let the older claim's release undo the newer claim", async () => {
    const [linkA, linkB, claimA, claimB] = [
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ];
    const id = await pendingRow(linkA);
    await claim(id, linkA, claimA);
    await resend(id, linkB);
    await claim(id, linkB, claimB);

    await release(id, claimA, linkA);

    expect((await read(id)).jwt_nonce).toBe(claimB);
  });

  it('restores the link after a failure, so it can be used again', async () => {
    const [link, claimId] = [randomUUID(), randomUUID()];
    const id = await pendingRow(link);
    await claim(id, link, claimId);

    await release(id, claimId, link);

    expect((await read(id)).jwt_nonce).toBe(link);
    expect(await claim(id, link, randomUUID())).not.toBeNull();
  });

  it('recovers with a resend when a request died holding the claim', async () => {
    const [linkA, linkB] = [randomUUID(), randomUUID()];
    const id = await pendingRow(linkA);
    await claim(id, linkA, randomUUID());

    expect(await claim(id, linkA, randomUUID())).toBeNull();
    await resend(id, linkB);
    expect(await claim(id, linkB, randomUUID())).not.toBeNull();
  });
});
