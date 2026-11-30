import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Real-database check of the one-address-per-person index (migration 0109).
 * Runs only when a database URL is set (`BRANCH_DB_URL` or `DEFAULT_DB_URL`);
 * use a throwaway database that has run the migrations. It creates its own
 * rows (slugs prefixed `addr-uniq-test-`), removes leftovers of an earlier run
 * first, and deletes its rows afterwards. Each test uses its own wallet, so it
 * passes alone and in any order.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const HAS_DB = Boolean(process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL);
const PREFIX = 'addr-uniq-test';
const FIRST_HOLDER_WALLET = '0xa1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1';
const DUPLICATE_WALLET = '0xB2b2B2b2B2b2B2b2B2b2B2b2B2b2B2b2B2b2B2b2';

describe.skipIf(!HAS_DB)('people wallet address uniqueness (database)', () => {
  let db: typeof import('@hypha-platform/storage-postgres')['db'];
  let people: typeof import('@hypha-platform/storage-postgres')['people'];
  let like: typeof import('drizzle-orm')['like'];
  let n = 0;

  const insert = (address: string | null) => {
    n += 1;
    return db.insert(people).values({
      sub: `${PREFIX}-${n}`,
      slug: `${PREFIX}-${n}`,
      name: 'Test',
      address,
    });
  };

  /** The error text of a rejected insert, including its cause. */
  const rejectionText = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).not.toBeNull();
    return [error, (error as { cause?: unknown })?.cause]
      .map((e) => (e instanceof Error ? e.message : String(e ?? '')))
      .join('\n');
  };

  const cleanUp = () =>
    db.delete(people).where(like(people.slug, `${PREFIX}-%`));

  beforeAll(async () => {
    const tables = await import('@hypha-platform/storage-postgres');
    db = tables.db;
    people = tables.people;
    ({ like } = await import('drizzle-orm'));
    await cleanUp();
  });

  afterAll(async () => {
    if (db) await cleanUp();
  });

  it('accepts the first holder of an address', async () => {
    await expect(insert(FIRST_HOLDER_WALLET)).resolves.toBeDefined();
  });

  it('refuses a second holder of the same address, in any letter case', async () => {
    await insert(DUPLICATE_WALLET);
    expect(await rejectionText(insert(DUPLICATE_WALLET))).toContain(
      'people_web3_address_lower_unique',
    );
    expect(
      await rejectionText(insert(DUPLICATE_WALLET.toLowerCase())),
    ).toContain('people_web3_address_lower_unique');
  });

  it('allows any number of people without an address', async () => {
    await expect(insert(null)).resolves.toBeDefined();
    await expect(insert(null)).resolves.toBeDefined();
    await expect(insert('')).resolves.toBeDefined();
    await expect(insert('')).resolves.toBeDefined();
  });
});
