import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Real-database check of who an on-chain address is in Hypha, for a space's member list (#2610
 * batch 4a): matching ignores case and spaces, space actors are not people, archived spaces come
 * last and marked, and only the listed columns come back (never the email or the account id). Runs only
 * when a database URL is set (`BRANCH_DB_URL` or `DEFAULT_DB_URL`); use a throwaway database. It
 * creates its own rows (prefixed `mcp-batch4a-roster-`) and deletes them after.
 */
vi.mock('server-only', () => ({}));
vi.setConfig({ testTimeout: 90_000, hookTimeout: 400_000 });

const HAS_DB = Boolean(process.env.BRANCH_DB_URL || process.env.DEFAULT_DB_URL);
const PREFIX = `mcp-batch4a-roster-${Date.now()}`;
const STAMP = Date.now().toString(16).padStart(12, '0').slice(-12);
/** Addresses unique to this run: a fixed head, the run's stamp, an index. */
const ADDR = (i: number) => `0xbeef${STAMP}${String(i).padStart(24, '0')}`;

describe.skipIf(!HAS_DB)('member roster lookups (database)', () => {
  let db: typeof import('@hypha-platform/storage-postgres')['db'];
  let t: typeof import('@hypha-platform/storage-postgres');
  let q: typeof import('../member-roster-queries');
  let like: typeof import('drizzle-orm')['like'];
  let anaId: number;

  beforeAll(async () => {
    t = await import('@hypha-platform/storage-postgres');
    db = t.db;
    q = await import('../member-roster-queries');
    ({ like } = await import('drizzle-orm'));
    const people = await db
      .insert(t.people)
      .values([
        {
          sub: `${PREFIX}-ana`,
          slug: `${PREFIX}-ana`,
          name: 'Ana',
          surname: 'Example',
          nickname: 'ana',
          email: `${PREFIX}@example.invalid`,
          // Stored with upper case and spaces: still matched.
          address: `  ${ADDR(1).toUpperCase().replace('0X', '0x')}  `,
        },
        {
          // A space actor is a pseudo-person, never a member.
          sub: `space:${PREFIX}`,
          slug: `${PREFIX}-actor`,
          address: ADDR(2),
        },
      ])
      .returning();
    anaId = people[0]!.id;
    await db.insert(t.spaces).values([
      {
        title: 'Beta',
        slug: `${PREFIX}-beta`,
        address: ADDR(3).toUpperCase().replace('0X', '0x'),
        web3SpaceId: null,
      },
      {
        title: 'Gone',
        slug: `${PREFIX}-gone`,
        address: ADDR(4),
        isArchived: true,
      },
    ] as never);
  });

  afterAll(async () => {
    if (!db) return;
    await db.delete(t.people).where(like(t.people.slug, `${PREFIX}%`));
    await db.delete(t.spaces).where(like(t.spaces.slug, `${PREFIX}%`));
  });

  it('finds people by lowercase address, without space actors or private columns', async () => {
    const rows = await q.findPeopleByAddresses(
      { addresses: [ADDR(1), ADDR(2), ADDR(9)] },
      { db },
    );
    expect(rows).toEqual([
      {
        id: anaId,
        address: ADDR(1),
        slug: `${PREFIX}-ana`,
        name: 'Ana',
        surname: 'Example',
        nickname: 'ana',
      },
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/example\.invalid|-sub|space:/);
  });

  it('finds spaces by lowercase address, archived ones marked and last', async () => {
    const rows = await q.findSpacesByAddresses(
      { addresses: [ADDR(3), ADDR(4)] },
      { db },
    );
    expect(rows).toEqual([
      expect.objectContaining({
        address: ADDR(3),
        slug: `${PREFIX}-beta`,
        title: 'Beta',
        web3SpaceId: null,
        archived: false,
      }),
      expect.objectContaining({ address: ADDR(4), archived: true }),
    ]);
  });

  it('no addresses, no query', async () => {
    expect(await q.findPeopleByAddresses({ addresses: [] }, { db })).toEqual(
      [],
    );
    expect(await q.findSpacesByAddresses({ addresses: [] }, { db })).toEqual(
      [],
    );
  });
});
