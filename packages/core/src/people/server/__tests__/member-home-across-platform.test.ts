import { drizzle } from 'drizzle-orm/pg-proxy';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const chain = vi.hoisted(() => ({
  /** `web3SpaceId` to its levels, or `null` for a read that fails. */
  levels: new Map<number, { discoverability: bigint; access: bigint } | null>(),
  asked: [] as number[][],
}));

vi.mock('../../../common/server/web3-rpc/client', () => ({
  web3Client: {
    multicall: async ({
      contracts,
    }: {
      contracts: Array<{ args: readonly [bigint] }>;
    }) => {
      const ids = contracts.map((contract) => Number(contract.args[0]));
      chain.asked.push(ids);
      return ids.map((id) => {
        const level = chain.levels.get(id);
        return level
          ? { status: 'success', result: level }
          : { status: 'failure', error: new Error('rpc') };
      });
    },
  },
}));

import { readMemberHomeAcrossPlatform } from '../member-home-feed';

const NOW = new Date('2026-11-15T16:20:00.000Z');
const WINDOW = {
  from: new Date('2026-11-15T00:00:00.000Z'),
  to: new Date('2026-11-22T00:00:00.000Z'),
};
const PUBLIC = { discoverability: 0n, access: 0n };

type Query = { sql: string; params: unknown[] };

/**
 * A database that answers each query, in the order they are sent, with the
 * rows the test gives it, and keeps the SQL. Rows are arrays in the order of
 * the selected columns, as the driver returns them.
 */
function database(answers: unknown[][][]) {
  const queries: Query[] = [];
  const db = drizzle(async (sql, params) => {
    queries.push({ sql, params });
    return { rows: answers[queries.length - 1] ?? [] };
  });
  return { db: db as never, queries };
}

/** id, web3SpaceId, isArchived, flags, latest/soonest. */
const activeSpace = (
  id: number,
  web3SpaceId: number | null,
  flags: string[] = [],
) => [id, web3SpaceId, false, flags, '2026-11-14 10:00:00'];

/** A signal row, then the columns of its space. */
const signalRow = (id: number, title: string, spaceId: number) => [
  id,
  `signal-${id}`,
  title,
  'About it.',
  'Opportunity',
  3,
  '2026-11-14 10:00:00',
  spaceId,
  `space-${spaceId}`,
  `Space ${spaceId}`,
  spaceId + 100,
  false,
  [],
  null,
  null,
  null,
];

describe('readMemberHomeAcrossPlatform', () => {
  beforeEach(() => {
    chain.levels = new Map();
    chain.asked = [];
  });

  it('picks the public spaces first and reads items from those only', async () => {
    // Space 1 is private and busy; space 2 is public; 3 is network-only.
    chain.levels.set(101, { discoverability: 0n, access: 2n });
    chain.levels.set(102, PUBLIC);
    chain.levels.set(103, { discoverability: 1n, access: 0n });
    const { db, queries } = database([
      [activeSpace(1, 101), activeSpace(2, 102)],
      [activeSpace(3, 103)],
      [signalRow(21, 'Public signal', 2)],
      [],
    ]);
    const items = await readMemberHomeAcrossPlatform([7, 8], WINDOW, NOW, {
      db,
    });

    expect(queries).toHaveLength(4);
    // The spaces with something to show, one row per space.
    expect(queries[0]?.sql).toContain('group by "spaces"."id"');
    expect(queries[1]?.sql).toContain('group by "spaces"."id"');
    expect(chain.asked).toEqual([[101, 102, 103]]);
    // The item queries name the public space, and no other.
    for (const query of queries.slice(2)) {
      expect(query.sql).toMatch(/"spaces"\."id" in \(\$\d+\)/);
      expect(query.params).toContain(2);
      expect(query.params).not.toContain(1);
      expect(query.params).not.toContain(3);
    }
    // The viewer's own spaces are left out of every query.
    for (const query of queries) {
      expect(query.sql).toMatch(/"spaces"\."id" not in \(\$\d+, \$\d+\)/);
      expect(query.params).toEqual(expect.arrayContaining([7, 8]));
    }
    expect(items).toMatchObject([
      {
        kind: 'signal',
        id: 'signal:21',
        title: 'Public signal',
        spaceSlug: 'space-2',
      },
    ]);
  });

  it('reads no items when no space with something to show is public', async () => {
    chain.levels.set(101, { discoverability: 0n, access: 1n });
    const { db, queries } = database([[activeSpace(1, 101)], []]);
    expect(await readMemberHomeAcrossPlatform([], WINDOW, NOW, { db })).toEqual(
      [],
    );
    expect(queries).toHaveLength(2);
  });

  it('does not ask the chain when no space has anything to show', async () => {
    const { db, queries } = database([[], []]);
    expect(await readMemberHomeAcrossPlatform([], WINDOW, NOW, { db })).toEqual(
      [],
    );
    expect(queries).toHaveLength(2);
    expect(chain.asked).toEqual([]);
  });

  it('treats a space whose levels could not be read as not public', async () => {
    chain.levels.set(101, null);
    chain.levels.set(102, PUBLIC);
    const { db, queries } = database([
      [activeSpace(1, 101), activeSpace(2, 102)],
      [],
      [signalRow(21, 'Public signal', 2)],
      [],
    ]);
    const items = await readMemberHomeAcrossPlatform([], WINDOW, NOW, { db });
    expect(queries[2]?.params).toContain(2);
    expect(queries[2]?.params).not.toContain(1);
    expect(items.map((item) => item.title)).toEqual(['Public signal']);
  });

  it('leaves out sandbox, demo and unlisted spaces even when the chain says public', async () => {
    chain.levels.set(101, PUBLIC);
    chain.levels.set(102, PUBLIC);
    const { db, queries } = database([
      [activeSpace(1, 101, ['sandbox']), activeSpace(2, 102, ['demo'])],
      [activeSpace(3, null)],
    ]);
    expect(await readMemberHomeAcrossPlatform([], WINDOW, NOW, { db })).toEqual(
      [],
    );
    expect(queries).toHaveLength(2);
  });

  it('drops an item whose space is not public, whatever the query returned', async () => {
    chain.levels.set(102, PUBLIC);
    const { db } = database([
      [activeSpace(2, 102)],
      [],
      // A row from space 9, which nobody found public, slips into the answer.
      [signalRow(21, 'Public signal', 2), signalRow(22, 'Private signal', 9)],
      [],
    ]);
    const items = await readMemberHomeAcrossPlatform([], WINDOW, NOW, { db });
    expect(items.map((item) => item.title)).toEqual(['Public signal']);
    expect(JSON.stringify(items)).not.toContain('Private signal');
  });
});
