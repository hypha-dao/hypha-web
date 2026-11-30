import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Real-database check of the one-address-per-person index (migration 0109).
 * Runs only when a database URL is set (`BRANCH_DB_URL` or `DEFAULT_DB_URL`);
 * use a throwaway database that has run the migrations. It creates its own
 * rows (slugs prefixed `addr-uniq-`) and deletes them afterwards.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const HAS_DB = Boolean(process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL);
const PREFIX = `addr-uniq-${Date.now()}`;
const WALLET = `0x${Date.now().toString(16).padStart(40, 'a')}`;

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

  const duplicateError = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => null,
      (e: unknown) => e,
    );
    const text = [error, (error as { cause?: unknown })?.cause]
      .map((e) => (e instanceof Error ? e.message : String(e ?? '')))
      .join('\n');
    return text;
  };

  beforeAll(async () => {
    const tables = await import('@hypha-platform/storage-postgres');
    db = tables.db;
    people = tables.people;
    ({ like } = await import('drizzle-orm'));
  });

  afterAll(async () => {
    if (db) await db.delete(people).where(like(people.slug, `${PREFIX}-%`));
  });

  it('accepts the first holder of an address', async () => {
    await expect(insert(WALLET)).resolves.toBeDefined();
  });

  it('refuses a second holder of the same address, in any letter case', async () => {
    expect(await duplicateError(insert(WALLET))).toContain(
      'people_web3_address_lower_unique',
    );
    expect(
      await duplicateError(insert(WALLET.toUpperCase().replace('0X', '0x'))),
    ).toContain('people_web3_address_lower_unique');
  });

  it('allows any number of people without an address', async () => {
    await expect(insert(null)).resolves.toBeDefined();
    await expect(insert(null)).resolves.toBeDefined();
    await expect(insert('')).resolves.toBeDefined();
    await expect(insert('')).resolves.toBeDefined();
  });
});
