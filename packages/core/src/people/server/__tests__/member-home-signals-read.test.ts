import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../../common/server/web3-rpc/client', () => ({
  web3Client: { multicall: async () => [] },
}));

import {
  MEMBER_HOME_SIGNAL_PAGE_MAX,
  MEMBER_HOME_SIGNAL_PAGE_SIZE,
} from '../../member-home-feed';
import {
  decodeMemberHomeSignalCursor,
  encodeMemberHomeSignalCursor,
  readMemberHomeSignalsPage,
} from '../member-home-signals';

const NOW = new Date('2026-11-15T16:20:00.000Z');
/** The Home signals window: 90 days before `NOW`. */
const SINCE = '2026-08-17T16:20:00.000Z';
const WEEK = '2026-11-08T16:20:00.000Z';
const MONTH = '2026-10-16T16:20:00.000Z';
const VIEWER = 7;
const SPACES = [
  { id: 11, slug: 'hypha' },
  { id: 12, slug: 'energy' },
];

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

const isCounts = (query: Query) => query.sql.includes('count(*)');
const isUpvotes = (query: Query) => query.sql.includes('coherence_upvotes');
const isPage = (query: Query) => !isCounts(query) && !isUpvotes(query);

/** A grouped count row: space, type, all, week, month. */
const group = (
  space: string,
  type: string,
  all: number,
  week = 0,
  month = 0,
) => [space, type, all, week, month];

/** A signal row in the order the page query selects its columns. */
const signalRow = (
  id: number,
  {
    createdAt = '2026-11-10 10:00:00',
    lastCommentAt = null,
    assigneeIds = [],
    creator = null,
    type = 'Opportunity',
  }: {
    createdAt?: string;
    lastCommentAt?: string | null;
    assigneeIds?: number[];
    creator?:
      | [
          id: number,
          name: string | null,
          surname: string | null,
          avatar: string | null,
        ]
      | null;
    type?: string;
  } = {},
) => [
  id,
  `signal-${id}`,
  `!room-${id}:hypha`,
  `Signal ${id}`,
  'About it.',
  type,
  3,
  false,
  createdAt,
  createdAt,
  lastCommentAt,
  assigneeIds,
  null,
  ...(creator ?? [null, null, null, null]),
  // The sort keys as the database writes them, microseconds kept.
  `${(lastCommentAt ?? createdAt).slice(0, 19)}.000${String(id).padStart(
    3,
    '0',
  )}`,
  `${createdAt}.000${String(id).padStart(3, '0')}`,
  'hypha',
  'Hypha',
  101,
  null,
  null,
  null,
];

const ACTIVITY =
  'greatest("coherences"."created_at", ("coherences"."last_comment_at" at time zone \'UTC\'))';

describe('readMemberHomeSignalsPage', () => {
  it('reads nothing for a viewer with no spaces', async () => {
    const { db, queries } = database(() => []);
    expect(
      await readMemberHomeSignalsPage(
        [],
        VIEWER,
        NOW,
        { sort: 'activity' },
        { db },
      ),
    ).toEqual({
      items: [],
      total: 0,
      nextCursor: null,
      facets: { spaces: [], time: { all: 0, week: 0, month: 0 }, types: [] },
    });
    expect(queries).toEqual([]);
  });

  it('reads one page by latest activity, and counts every matching signal', async () => {
    const rows = [
      signalRow(1, {
        createdAt: '2026-09-01 10:00:00',
        lastCommentAt: '2026-11-15 09:00:00+00',
        creator: [VIEWER, 'Vlad', 'Hramtsov', 'https://img.test/vlad.png'],
        assigneeIds: [VIEWER],
      }),
      signalRow(3, {
        createdAt: '2026-11-15 08:00:00',
        creator: [9, ' Ada ', null, '  '],
        assigneeIds: [9, VIEWER],
      }),
      signalRow(2, { createdAt: '2026-11-14 10:00:00' }),
    ];
    const { db, queries } = database((query) => {
      if (isCounts(query)) {
        return [
          group('hypha', 'Opportunity', 200, 12, 80),
          group('energy', 'Need', 58, 3, 20),
        ];
      }
      if (isUpvotes(query)) return [];
      // Two were asked for, so the third row says there is a next page.
      return rows;
    });

    const page = await readMemberHomeSignalsPage(
      SPACES,
      VIEWER,
      NOW,
      { sort: 'activity', limit: 2 },
      { db },
    );

    const read = queries.find(isPage);
    expect(read?.sql).toMatch(
      new RegExp(
        `order by ${ACTIVITY.replace(
          /[()]/g,
          '\\$&',
        )} desc, "coherences"\\."created_at" desc, "coherences"\\."id" desc limit \\$\\d+$`,
      ),
    );
    // One more than the page, to know whether another page follows.
    expect(read?.params.at(-1)).toBe(3);
    // The member's spaces, inside the window a comment keeps a signal in.
    expect(read?.params).toEqual(expect.arrayContaining([11, 12, SINCE]));
    // As plain UTC timestamps, whatever the session time zone.
    expect(read?.sql).toMatch(
      /greatest\("coherences"\."created_at", "coherences"\."updated_at", \("coherences"\."last_comment_at" at time zone 'UTC'\)\) >= \$\d+::timestamp(?!tz)/,
    );
    expect(read?.sql).not.toContain('::timestamptz');
    // The first page has no cursor to start after.
    expect(read?.sql).not.toContain(') < (');
    expect(read?.sql).toContain(
      'left join "people" on "people"."id" = "coherences"."creator_id"',
    );

    // The counts are grouped by space and type, with the week and the month.
    const counts = queries.find(isCounts);
    expect(counts?.sql).toMatch(
      /group by "spaces"\."slug", "coherences"\."type"$/,
    );
    expect(counts?.sql).not.toContain(' limit ');
    expect(counts?.params).toEqual(
      expect.arrayContaining([11, 12, SINCE, WEEK, MONTH]),
    );

    // Votes are read for the signals of the page only.
    const upvotes = queries.filter(isUpvotes);
    expect(upvotes).toHaveLength(1);
    expect(upvotes[0]?.params).toEqual(expect.arrayContaining([1, 3]));
    expect(upvotes[0]?.params).not.toContain(2);

    expect(page.items.map((item) => item.id)).toEqual([1, 3]);
    // Every matching signal, not the two that were read.
    expect(page.total).toBe(258);
    expect(page.facets).toEqual({
      spaces: [
        { slug: 'energy', count: 58 },
        { slug: 'hypha', count: 200 },
      ],
      time: { all: 258, week: 15, month: 100 },
      types: [
        { type: 'Opportunity', count: 200 },
        { type: 'Need', count: 58 },
      ],
    });
    expect(page.items[0]).toMatchObject({
      slug: 'signal-1',
      createdAt: '2026-09-01T10:00:00.000Z',
      lastCommentAt: '2026-11-15T09:00:00.000Z',
      creator: {
        id: VIEWER,
        name: 'Vlad Hramtsov',
        avatarUrl: 'https://img.test/vlad.png',
      },
      // The viewer raised it: listed as its assignee, and not "assigned".
      assignedToViewer: false,
    });
    // Whether the viewer raised it is not sent: nothing shows it.
    expect(page.items[0]).not.toHaveProperty('createdByViewer');
    expect(page.items[1]).toMatchObject({
      lastCommentAt: null,
      creator: { id: 9, name: 'Ada', avatarUrl: null },
      assignedToViewer: true,
    });
    // The next page starts after the last signal of this one.
    expect(page.nextCursor).not.toBeNull();
    expect(decodeMemberHomeSignalCursor(page.nextCursor!, 'activity')).toEqual({
      sort: 'activity',
      activity: '2026-11-15 08:00:00.000003',
      created: '2026-11-15 08:00:00.000003',
      id: 3,
    });
  });

  it('names no creator for a signal no person raised', async () => {
    const { db } = database((query) => {
      if (isCounts(query)) return [group('hypha', 'Opportunity', 1)];
      if (isUpvotes(query)) return [];
      return [signalRow(5, { assigneeIds: [VIEWER] })];
    });
    const page = await readMemberHomeSignalsPage(
      SPACES,
      VIEWER,
      NOW,
      { sort: 'activity' },
      { db },
    );
    expect(page.items[0]).toMatchObject({
      creator: null,
      assignedToViewer: true,
    });
  });

  it('says there is no next page when the rows fit the page', async () => {
    const { db, queries } = database((query) => {
      if (isCounts(query)) return [group('hypha', 'Opportunity', 2)];
      if (isUpvotes(query)) return [];
      return [signalRow(2), signalRow(1)];
    });
    const page = await readMemberHomeSignalsPage(
      SPACES,
      VIEWER,
      NOW,
      { sort: 'newest' },
      { db },
    );
    expect(page.nextCursor).toBeNull();
    expect(page.items).toHaveLength(2);
    expect(queries.find(isPage)?.params.at(-1)).toBe(
      MEMBER_HOME_SIGNAL_PAGE_SIZE + 1,
    );
  });

  it('starts the next page by latest activity after the last signal of the page before', async () => {
    const { db, queries } = database((query) => {
      if (isCounts(query)) return [group('hypha', 'Opportunity', 258)];
      if (isUpvotes(query)) return [];
      return [signalRow(40)];
    });
    const cursor = {
      sort: 'activity' as const,
      activity: '2026-11-01 09:30:00.123456',
      created: '2026-10-20 08:00:00.654321',
      id: 77,
    };
    const page = await readMemberHomeSignalsPage(
      SPACES,
      VIEWER,
      NOW,
      { sort: 'activity', cursor },
      { db },
    );
    const read = queries.find(isPage);
    expect(read?.sql).toMatch(
      new RegExp(
        `\\(${ACTIVITY.replace(
          /[()]/g,
          '\\$&',
        )}, "coherences"\\."created_at", "coherences"\\."id"\\) < \\(\\$\\d+::timestamp, \\$\\d+::timestamp, \\$\\d+::integer\\)`,
      ),
    );
    expect(read?.params).toEqual(
      expect.arrayContaining([cursor.activity, cursor.created, cursor.id]),
    );
    // No row number anywhere: the page is found by its sort keys.
    expect(read?.sql).not.toContain('offset');
    // The total is still of every matching signal.
    expect(page.total).toBe(258);
    expect(page.items.map((item) => item.id)).toEqual([40]);
  });

  it('orders and pages by when the signal was raised under newest', async () => {
    const { db, queries } = database((query) => {
      if (isCounts(query)) return [group('hypha', 'Opportunity', 130)];
      if (isUpvotes(query)) return [];
      return [signalRow(40)];
    });
    await readMemberHomeSignalsPage(
      SPACES,
      VIEWER,
      NOW,
      {
        sort: 'newest',
        cursor: {
          sort: 'newest',
          activity: '2026-11-01 09:30:00.123456',
          created: '2026-10-20 08:00:00.654321',
          id: 77,
        },
      },
      { db },
    );
    const read = queries.find(isPage);
    expect(read?.sql).toMatch(
      /\("coherences"\."created_at", "coherences"\."id"\) < \(\$\d+::timestamp, \$\d+::integer\)/,
    );
    expect(read?.sql).toMatch(
      /order by "coherences"\."created_at" desc, "coherences"\."id" desc limit \$\d+$/,
    );
    expect(read?.params).toEqual(
      expect.arrayContaining(['2026-10-20 08:00:00.654321', 77]),
    );
    expect(read?.params).not.toContain('2026-11-01 09:30:00.123456');
  });

  it('narrows the page to the chosen member spaces, and counts the spaces without that choice', async () => {
    const { db, queries } = database((query) => {
      if (isCounts(query)) {
        return [
          group('hypha', 'Opportunity', 200),
          group('energy', 'Need', 58),
        ];
      }
      if (isUpvotes(query)) return [];
      return [signalRow(9)];
    });
    const page = await readMemberHomeSignalsPage(
      SPACES,
      VIEWER,
      NOW,
      // A slug of a space the viewer is not in is dropped.
      { sort: 'activity', spaces: ['energy', 'not-mine'] },
      { db },
    );
    const read = queries.find(isPage);
    expect(read?.params).toContain(12);
    expect(read?.params).not.toContain(11);
    // The space counts stay those of every member space.
    expect(queries.find(isCounts)?.params).toEqual(
      expect.arrayContaining([11, 12]),
    );
    expect(page.total).toBe(58);
    expect(page.facets.spaces).toEqual([
      { slug: 'energy', count: 58 },
      { slug: 'hypha', count: 200 },
    ]);
  });

  it("reads no signal when only other people's spaces are chosen", async () => {
    const { db, queries } = database((query) => {
      if (isCounts(query)) return [group('hypha', 'Opportunity', 200)];
      return [signalRow(9)];
    });
    const page = await readMemberHomeSignalsPage(
      SPACES,
      VIEWER,
      NOW,
      { sort: 'activity', spaces: ['not-mine'] },
      { db },
    );
    expect(page.items).toEqual([]);
    expect(page.total).toBe(0);
    expect(page.nextCursor).toBeNull();
    expect(queries.filter(isPage)).toEqual([]);
  });

  it('narrows the page by time and by type, as the rows store the type', async () => {
    const { db, queries } = database((query) => {
      if (isCounts(query)) {
        return [
          group('hypha', 'Need', 30, 4, 10),
          group('hypha', ' Need ', 2, 1, 2),
          group('hypha', 'Opportunity', 200, 12, 80),
        ];
      }
      if (isUpvotes(query)) return [];
      return [signalRow(9, { type: 'Need' })];
    });
    const page = await readMemberHomeSignalsPage(
      SPACES,
      VIEWER,
      NOW,
      { sort: 'activity', time: 'week', type: 'Need' },
      { db },
    );
    const read = queries.find(isPage);
    expect(read?.sql).toMatch(/"coherences"\."type" in \(\$\d+, \$\d+\)/);
    expect(read?.params).toEqual(expect.arrayContaining(['Need', ' Need ']));
    expect(read?.params).not.toContain('Opportunity');
    expect(read?.sql).toContain(`${ACTIVITY} >= `);
    expect(read?.sql).not.toContain('::timestamptz');
    expect(read?.params).toContain(WEEK);
    expect(page.total).toBe(5);
    expect(page.facets.time).toEqual({ all: 32, week: 5, month: 12 });
    expect(page.facets.types).toEqual([
      { type: 'Opportunity', count: 12 },
      { type: 'Need', count: 5 },
    ]);
  });

  it('reads no page for a type no signal has', async () => {
    const { db, queries } = database((query) => {
      if (isCounts(query)) return [group('hypha', 'Opportunity', 200)];
      return [signalRow(9)];
    });
    const page = await readMemberHomeSignalsPage(
      SPACES,
      VIEWER,
      NOW,
      { sort: 'activity', type: 'Risk' },
      { db },
    );
    expect(page).toMatchObject({ items: [], total: 0, nextCursor: null });
    expect(page.facets.types).toEqual([{ type: 'Opportunity', count: 200 }]);
    expect(queries.filter(isPage)).toEqual([]);
  });

  it('searches the signal title and the space name, every word, wildcards as text', async () => {
    const { db, queries } = database((query) => {
      if (isCounts(query)) return [group('hypha', 'Opportunity', 4)];
      if (isUpvotes(query)) return [];
      return [signalRow(9)];
    });
    await readMemberHomeSignalsPage(
      SPACES,
      VIEWER,
      NOW,
      { sort: 'activity', query: 'Office 100%_done\\' },
      { db },
    );
    for (const query of [queries.find(isCounts), queries.find(isPage)]) {
      expect(
        query?.sql.match(
          /\("coherences"\."title" \|\| ' ' \|\| "spaces"\."title"\) ilike \$\d+/g,
        ),
      ).toHaveLength(2);
      expect(query?.params).toEqual(
        expect.arrayContaining(['%office%', '%100\\%\\_done\\\\%']),
      );
    }
  });

  it('asks for the page size by default and never for more than the most', async () => {
    const limits: unknown[] = [];
    const { db } = database((query) => {
      if (isCounts(query)) return [group('hypha', 'Opportunity', 500)];
      if (isUpvotes(query)) return [];
      limits.push(query.params.at(-1));
      return [];
    });
    for (const limit of [undefined, 5, 5000, 0, Number.NaN]) {
      await readMemberHomeSignalsPage(
        SPACES,
        VIEWER,
        NOW,
        { sort: 'activity', limit },
        { db },
      );
    }
    expect(limits).toEqual([
      MEMBER_HOME_SIGNAL_PAGE_SIZE + 1,
      6,
      MEMBER_HOME_SIGNAL_PAGE_MAX + 1,
      2,
      MEMBER_HOME_SIGNAL_PAGE_SIZE + 1,
    ]);
  });

  it('still lists signals, by when they were raised, on a database without the comment time', async () => {
    const { db, queries } = database((query) => {
      if (query.sql.includes('last_comment_at')) {
        throw Object.assign(
          new Error('column coherences.last_comment_at does not exist'),
          { code: '42703' },
        );
      }
      if (isCounts(query)) return [group('hypha', 'Opportunity', 2)];
      if (isUpvotes(query)) return [];
      return [signalRow(3), signalRow(2)];
    });

    const page = await readMemberHomeSignalsPage(
      SPACES,
      VIEWER,
      NOW,
      { sort: 'activity' },
      { db },
    );

    expect(page.total).toBe(2);
    expect(page.items.map((item) => item.id)).toEqual([3, 2]);
    expect(page.items.every((item) => item.lastCommentAt === null)).toBe(true);
    const retried = queries.filter(
      (query) => !query.sql.includes('last_comment_at') && !isUpvotes(query),
    );
    expect(retried).toHaveLength(2);
    expect(retried.find(isPage)?.sql).toContain(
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
      readMemberHomeSignalsPage(
        SPACES,
        VIEWER,
        NOW,
        { sort: 'activity' },
        { db },
      ),
    ).rejects.toThrow();
  });
});

describe('the signals cursor', () => {
  const cursor = {
    sort: 'activity' as const,
    activity: '2026-11-01 09:30:00.123456',
    created: '2026-10-20 08:00:00.654321',
    id: 77,
  };

  it('comes back as it was written', () => {
    const text = encodeMemberHomeSignalCursor(cursor);
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeMemberHomeSignalCursor(text, 'activity')).toEqual(cursor);
  });

  it('is refused for the other order', () => {
    expect(
      decodeMemberHomeSignalCursor(
        encodeMemberHomeSignalCursor(cursor),
        'newest',
      ),
    ).toBeNull();
  });

  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

  it.each([
    ['text that is not a cursor', 'not a cursor'],
    ['an empty text', ''],
    ['a value that is not a list', encode({ id: 1 })],
    ['a list that is too short', encode(['activity', cursor.activity, 1])],
    [
      'a time that is not one',
      encode(['activity', "2026-11-01'; drop table x; --", cursor.created, 1]),
    ],
    [
      'a time without microseconds',
      encode(['activity', '2026-11-01 09:30:00', cursor.created, 1]),
    ],
    [
      'an id that is not a whole number',
      encode(['activity', cursor.activity, cursor.created, 1.5]),
    ],
    ['an id of zero', encode(['activity', cursor.activity, cursor.created, 0])],
    [
      'an id given as text',
      encode(['activity', cursor.activity, cursor.created, '7']),
    ],
  ])('is refused for %s', (_case, raw) => {
    expect(decodeMemberHomeSignalCursor(raw, 'activity')).toBeNull();
  });
});
