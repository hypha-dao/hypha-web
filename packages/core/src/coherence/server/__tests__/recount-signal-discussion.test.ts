import { drizzle } from 'drizzle-orm/pg-proxy';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const matrix = vi.hoisted(() => ({
  summary: { comments: 0, lastReplyAt: null as number | null },
  reachedStart: true,
}));

vi.mock('../../../matrix/server/matrix-http-client', () => ({
  getMatrixBotAsToken: () => 'token',
  getMatrixHomeserverUrl: () => 'https://matrix.example',
  matrixJoinRoom: async () => undefined,
  matrixListRoomMessages: async () => ({ chunk: [] }),
}));

vi.mock('../../../matrix/human-discussion-count', () => ({
  collectDiscussionTimeline: async () => ({
    events: [],
    reachedStart: matrix.reachedStart,
  }),
  summarizeHumanDiscussionTimeline: () => matrix.summary,
}));

import { recountSignalDiscussionByRoomId } from '../recount-signal-discussion';

type Query = { sql: string; params: unknown[] };

function database(answer: (query: Query) => unknown[][]) {
  const queries: Query[] = [];
  const db = drizzle(async (sql, params) => {
    const query = { sql, params };
    queries.push(query);
    return { rows: answer(query) };
  });
  return {
    db: db as never,
    queries,
    updates: () => queries.filter((query) => query.sql.startsWith('update')),
  };
}

const ROOM = '!signal:hypha';
const LAST = Date.parse('2026-11-15T09:00:00.000Z');

describe('recountSignalDiscussionByRoomId', () => {
  beforeEach(() => {
    matrix.summary = { comments: 4, lastReplyAt: LAST };
    matrix.reachedStart = true;
  });

  it('stores the comment total and when the last comment was made', async () => {
    const { db, updates } = database((query) =>
      query.sql.startsWith('select') ? [[31, 'solar', 3, null]] : [],
    );

    expect(
      await recountSignalDiscussionByRoomId({ roomId: ROOM }, { db }),
    ).toEqual({
      slug: 'solar',
      comments: 4,
      lastCommentAt: new Date(LAST),
      updated: true,
    });

    expect(updates()).toHaveLength(1);
    const [update] = updates();
    expect(update?.sql).toContain('"messages" = ');
    expect(update?.sql).toContain('"last_comment_at" = ');
    // A comment is not an edit of the signal.
    expect(update?.sql).not.toContain('updated_at');
    expect(update?.params).toEqual([4, new Date(LAST).toISOString(), 31]);
  });

  it('stores the comment time when only that is missing', async () => {
    const { db, updates } = database((query) =>
      query.sql.startsWith('select') ? [[31, 'solar', 4, null]] : [],
    );
    const recount = await recountSignalDiscussionByRoomId(
      { roomId: ROOM },
      { db },
    );
    expect(recount?.updated).toBe(true);
    expect(updates()).toHaveLength(1);
  });

  it('writes nothing when the total and the last comment already match', async () => {
    const { db, updates } = database((query) =>
      query.sql.startsWith('select')
        ? [[31, 'solar', 4, '2026-11-15 09:00:00+00']]
        : [],
    );
    expect(
      await recountSignalDiscussionByRoomId({ roomId: ROOM }, { db }),
    ).toMatchObject({ comments: 4, updated: false });
    expect(updates()).toEqual([]);
  });

  it('clears the comment time when no comment is left', async () => {
    matrix.summary = { comments: 0, lastReplyAt: null };
    const { db, updates } = database((query) =>
      query.sql.startsWith('select')
        ? [[31, 'solar', 1, '2026-11-15 09:00:00+00']]
        : [],
    );
    expect(
      await recountSignalDiscussionByRoomId({ roomId: ROOM }, { db }),
    ).toEqual({
      slug: 'solar',
      comments: 0,
      lastCommentAt: null,
      updated: true,
    });
    expect(updates()[0]?.params).toEqual([0, null, 31]);
  });

  it('writes nothing when the room history does not reach its start', async () => {
    matrix.reachedStart = false;
    const { db, updates } = database((query) =>
      query.sql.startsWith('select') ? [[31, 'solar', 3, null]] : [],
    );
    expect(
      await recountSignalDiscussionByRoomId({ roomId: ROOM }, { db }),
    ).toBeNull();
    expect(updates()).toEqual([]);
  });

  it('keeps counting comments on a database without the comment time', async () => {
    const { db, updates } = database((query) => {
      if (query.sql.includes('last_comment_at')) {
        throw Object.assign(
          new Error('column "last_comment_at" does not exist'),
          { code: '42703' },
        );
      }
      return query.sql.startsWith('select') ? [[31, 'solar', 3]] : [];
    });
    expect(
      await recountSignalDiscussionByRoomId({ roomId: ROOM }, { db }),
    ).toMatchObject({ slug: 'solar', comments: 4, updated: true });
    expect(updates()).toHaveLength(1);
    expect(updates()[0]?.sql).not.toContain('last_comment_at');
    expect(updates()[0]?.params).toEqual([4, 31]);
  });
});
