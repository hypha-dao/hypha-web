import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../../common/server/web3-rpc/client', () => ({
  web3Client: { multicall: async () => [] },
}));

import { MEMBER_HOME_SIGNAL_LIMIT } from '../../member-home-feed';
import { readMemberHomeSignals } from '../member-home-feed';

const SINCE = new Date('2026-08-17T16:20:00.000Z');
const VIEWER = 7;

type Query = { sql: string; params: unknown[] };

/**
 * A database that answers each query with what `answer` gives for it, and
 * keeps the SQL. Rows are arrays in the order of the selected columns, as the
 * driver returns them.
 */
function database(answer: (query: Query) => unknown[][]) {
  const queries: Query[] = [];
  const db = drizzle(async (sql, params) => {
    const query = { sql, params };
    queries.push(query);
    return { rows: answer(query) };
  });
  return { db: db as never, queries };
}

const isCount = (query: Query) => query.sql.includes('count(*)');
const isUpvotes = (query: Query) => query.sql.includes('coherence_upvotes');
const isByActivity = (query: Query) =>
  !isCount(query) && /order by greatest\(/.test(query.sql);
const isByNewest = (query: Query) =>
  !isCount(query) &&
  !isUpvotes(query) &&
  /order by "coherences"\."created_at" desc/.test(query.sql);

/** A signal row in the order `readMemberHomeSignals` selects its columns. */
const signalRow = (
  id: number,
  {
    createdAt = '2026-11-10 10:00:00',
    lastCommentAt = null,
    assigneeIds = [],
  }: {
    createdAt?: string;
    lastCommentAt?: string | null;
    assigneeIds?: number[];
  } = {},
) => [
  id,
  `signal-${id}`,
  `!room-${id}:hypha`,
  `Signal ${id}`,
  'About it.',
  'Opportunity',
  3,
  false,
  createdAt,
  createdAt,
  lastCommentAt,
  assigneeIds,
  null,
  'hypha',
  'Hypha',
  101,
  null,
  null,
  null,
];

describe('readMemberHomeSignals', () => {
  it('reads nothing for a viewer with no spaces', async () => {
    const { db, queries } = database(() => []);
    expect(await readMemberHomeSignals([], VIEWER, SINCE, { db })).toEqual({
      total: 0,
      items: [],
    });
    expect(queries).toEqual([]);
  });

  it('reads the first 100 by latest activity and the first 100 by newest, each signal once', async () => {
    const commented = signalRow(1, {
      createdAt: '2026-09-01 10:00:00',
      lastCommentAt: '2026-11-15 09:00:00+00',
    });
    const shared = signalRow(2, {
      createdAt: '2026-11-14 10:00:00',
      assigneeIds: [VIEWER],
    });
    const fresh = signalRow(3, { createdAt: '2026-11-15 08:00:00' });
    const { db, queries } = database((query) => {
      if (isCount(query)) return [[258]];
      if (isByActivity(query)) return [commented, fresh, shared];
      if (isByNewest(query)) return [fresh, shared];
      return [];
    });

    const signals = await readMemberHomeSignals([11, 12], VIEWER, SINCE, {
      db,
    });

    const byActivity = queries.find(isByActivity);
    const byNewest = queries.find(isByNewest);
    expect(byActivity?.sql).toMatch(
      /order by greatest\("coherences"\."created_at", \("coherences"\."last_comment_at" at time zone 'UTC'\)\) desc, "coherences"\."created_at" desc, "coherences"\."id" desc limit \$\d+$/,
    );
    expect(byNewest?.sql).toMatch(
      /order by "coherences"\."created_at" desc, "coherences"\."id" desc limit \$\d+$/,
    );
    for (const query of [byActivity, byNewest]) {
      expect(query?.params.at(-1)).toBe(MEMBER_HOME_SIGNAL_LIMIT);
      // Both lists are of the member's spaces, inside the same window, which
      // a comment keeps a signal in.
      expect(query?.params).toEqual(expect.arrayContaining([11, 12]));
      expect(query?.params).toContain(SINCE.toISOString());
      expect(query?.sql).toContain(
        `greatest("coherences"."created_at", "coherences"."updated_at", ("coherences"."last_comment_at" at time zone 'UTC')) >=`,
      );
    }
    // Votes are read once, for every signal of either list.
    const upvotes = queries.filter(isUpvotes);
    expect(upvotes).toHaveLength(1);
    expect(upvotes[0]?.params).toEqual(expect.arrayContaining([1, 2, 3]));

    // The count is of the whole window, not of what was read.
    expect(signals.total).toBe(258);
    expect(signals.items.map((item) => item.id)).toEqual([1, 3, 2]);
    expect(signals.items[0]).toMatchObject({
      slug: 'signal-1',
      createdAt: '2026-09-01T10:00:00.000Z',
      lastCommentAt: '2026-11-15T09:00:00.000Z',
      assignedToViewer: false,
    });
    expect(signals.items[1]).toMatchObject({
      createdAt: '2026-11-15T08:00:00.000Z',
      lastCommentAt: null,
    });
    expect(signals.items[2]).toMatchObject({ assignedToViewer: true });
  });

  it('still lists signals, by when they were raised, on a database without the comment time', async () => {
    const { db, queries } = database((query) => {
      if (query.sql.includes('last_comment_at')) {
        throw Object.assign(
          new Error('column coherences.last_comment_at does not exist'),
          { code: '42703' },
        );
      }
      if (isCount(query)) return [[2]];
      if (isUpvotes(query)) return [];
      return [signalRow(3), signalRow(2)];
    });

    const signals = await readMemberHomeSignals([11], VIEWER, SINCE, { db });

    expect(signals.total).toBe(2);
    expect(signals.items.map((item) => item.id)).toEqual([3, 2]);
    expect(signals.items.every((item) => item.lastCommentAt === null)).toBe(
      true,
    );
    const retried = queries.filter(
      (query) => !query.sql.includes('last_comment_at') && !isUpvotes(query),
    );
    expect(retried).toHaveLength(3);
    expect(retried.find(isByActivity)?.sql).toContain(
      'order by greatest("coherences"."created_at", null::timestamp) desc',
    );
  });

  it('does not hide any other database error', async () => {
    const { db } = database(() => {
      throw Object.assign(new Error('connection refused'), {
        code: 'ECONNREFUSED',
      });
    });
    await expect(
      readMemberHomeSignals([11], VIEWER, SINCE, { db }),
    ).rejects.toThrow();
  });
});
