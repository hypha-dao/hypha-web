import { getTableColumns } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { spaceScheduledItems } from '@hypha-platform/storage-postgres';

vi.mock('server-only', () => ({}));

const chain = vi.hoisted(() => ({
  spaces: [] as Array<{
    id: number;
    slug: string;
    title: string;
    description: null;
    logoUrl: null;
  }>,
}));

vi.mock('../member-intelligence', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../member-intelligence')>()),
  loadChainMemberSpaces: async () => chain.spaces,
}));

import {
  getMemberHomeAdventureDirectory,
  readMemberHomeCalls,
} from '../member-home-feed';

const SPACE = {
  id: 1,
  slug: 'build',
  title: 'Build',
  description: null,
  logoUrl: null,
};
const WINDOW = {
  from: new Date('2026-11-15T00:00:00.000Z'),
  to: new Date('2026-11-22T00:00:00.000Z'),
};

type Query = { sql: string; limit: number; offset: number };

/**
 * A database that answers each query from its SQL and its page. Rows are
 * arrays in the order of the selected columns, as the driver returns them.
 */
function database(answer: (query: Query) => unknown[][]) {
  const queries: Query[] = [];
  const db = drizzle(async (sql, params) => {
    // The first page is sent with no offset at all.
    const paged = / offset \$\d+$/.test(sql);
    const query = {
      sql,
      limit: Number(params.at(paged ? -2 : -1)),
      offset: paged ? Number(params.at(-1)) : 0,
    };
    queries.push(query);
    return { rows: answer(query) };
  });
  return { db: db as never, queries };
}

const SCHEDULED_COLUMNS = Object.keys(getTableColumns(spaceScheduledItems));

/** One `space_scheduled_items` row, every column, in table order. */
function scheduledRow(overrides: Record<string, unknown>): unknown[] {
  const row: Record<string, unknown> = {
    id: 1,
    spaceId: SPACE.id,
    creatorId: 1,
    title: 'Call',
    description: null,
    type: 'call',
    startsAt: '2020-01-01T10:00:00.000Z',
    endsAt: '2020-01-01T11:00:00.000Z',
    allDay: false,
    timezone: null,
    location: null,
    meetingUrl: null,
    color: null,
    recurrenceRule: null,
    recurrenceUntil: null,
    matrixRoomId: null,
    matrixAutoLink: false,
    reminderMinutesBefore: null,
    coherenceId: null,
    createdAt: '2020-01-01 10:00:00',
    updatedAt: '2020-01-01 10:00:00',
    ...overrides,
  };
  return SCHEDULED_COLUMNS.map((column) => row[column] ?? null);
}

/**
 * A yearly series that began years ago and never ends: it matches the filter
 * and sorts first, and has nothing in the window (its day is 1 January).
 */
const oldSeries = (id: number) =>
  scheduledRow({ id, title: `Old ${id}`, recurrenceRule: 'FREQ=YEARLY' });

const thisWeek = (id: number) =>
  scheduledRow({
    id,
    title: 'This week',
    startsAt: '2026-11-17T15:00:00.000Z',
    endsAt: '2026-11-17T16:00:00.000Z',
  });

describe('readMemberHomeCalls', () => {
  it('finds a call of this week behind a full page of old series', async () => {
    const { db, queries } = database(({ offset }) =>
      offset === 0
        ? Array.from({ length: 500 }, (_, index) => oldSeries(index + 1))
        : [thisWeek(900)],
    );

    const calls = await readMemberHomeCalls([SPACE], WINDOW, { db });

    expect(queries.map(({ limit, offset }) => [limit, offset])).toEqual([
      [500, 0],
      [500, 500],
    ]);
    expect(calls.map((call) => [call.itemId, call.title])).toEqual([
      [900, 'This week'],
    ]);
    expect(calls[0]).toMatchObject({
      startsAt: '2026-11-17T15:00:00.000Z',
      spaceSlug: 'build',
    });
  });

  it('asks once when the series fit one page', async () => {
    const { db, queries } = database(() => [oldSeries(1), thisWeek(2)]);

    const calls = await readMemberHomeCalls([SPACE], WINDOW, { db });

    expect(queries).toHaveLength(1);
    expect(calls.map((call) => call.itemId)).toEqual([2]);
  });

  it('lists a series once when it is on two pages', async () => {
    const { db } = database(({ offset }) =>
      offset === 0
        ? [
            ...Array.from({ length: 499 }, (_, index) => oldSeries(index + 1)),
            thisWeek(900),
          ]
        : [thisWeek(900)],
    );

    const calls = await readMemberHomeCalls([SPACE], WINDOW, { db });

    expect(calls.map((call) => call.itemId)).toEqual([900]);
  });

  it('fails instead of leaving calls out when the pages run out', async () => {
    const { db, queries } = database(({ offset }) =>
      Array.from({ length: 500 }, (_, index) => oldSeries(offset + index + 1)),
    );

    await expect(readMemberHomeCalls([SPACE], WINDOW, { db })).rejects.toThrow(
      /calls not read whole/,
    );
    expect(queries.map(({ offset }) => offset)).toEqual([
      0, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500,
    ]);
  });

  it('asks nothing for a person in no space', async () => {
    const { db, queries } = database(() => []);

    expect(await readMemberHomeCalls([], WINDOW, { db })).toEqual([]);
    expect(queries).toHaveLength(0);
  });
});

/** The selected columns of a task row, in order. */
const taskRow = (id: number) => [
  id,
  `task-${id}`,
  `Task ${id}`,
  'todo',
  '2026-11-14 10:00:00',
  7,
  'Milestone',
  null,
  'quest',
  'Quest',
  SPACE.slug,
  SPACE.title,
  null,
  null,
  null,
];

/** The selected columns of a milestone row, in order. */
const milestoneRow = (id: number) => [
  id,
  `Milestone ${id}`,
  'active',
  null,
  3,
  1,
  'quest',
  'Quest',
  SPACE.slug,
  SPACE.title,
  null,
  null,
  null,
];

const PERSON_ROW = [[5, 'ada', '0x00000000000000000000000000000000000000aa']];

const reads = (queries: Query[], table: string) =>
  queries
    .filter(({ sql }) => sql.includes(`from "${table}"`))
    .map(({ limit, offset }) => [limit, offset]);

describe('getMemberHomeAdventureDirectory', () => {
  beforeEach(() => {
    chain.spaces = [SPACE];
  });

  it('reads every task and milestone, a page at a time', async () => {
    const { db, queries } = database(({ sql, offset }) => {
      if (sql.includes('from "people"')) return PERSON_ROW;
      if (sql.includes('from "space_quest_task_assignees"')) {
        const left = Math.max(0, 450 - offset);
        return Array.from({ length: Math.min(200, left) }, (_, index) =>
          taskRow(offset + index + 1),
        );
      }
      if (sql.includes('from "space_quest_milestones"')) {
        return offset === 0
          ? Array.from({ length: 200 }, (_, index) => milestoneRow(index + 1))
          : [milestoneRow(201)];
      }
      return [];
    });

    const directory = await getMemberHomeAdventureDirectory(
      { personId: 5 },
      { db },
    );

    expect(directory?.failed).toEqual([]);
    expect(directory?.tasks).toHaveLength(450);
    expect(directory?.tasks.at(-1)).toMatchObject({
      id: 450,
      slug: 'task-450',
    });
    expect(directory?.milestones).toHaveLength(201);
    expect(directory?.milestones[200]).toMatchObject({
      id: 201,
      tasks: { total: 3, done: 1 },
    });
    expect(directory?.quests).toEqual([]);
    expect(reads(queries, 'space_quest_task_assignees')).toEqual([
      [200, 0],
      [200, 200],
      [200, 400],
    ]);
    expect(reads(queries, 'space_quest_milestones')).toEqual([
      [200, 0],
      [200, 200],
    ]);
    expect(reads(queries, 'space_quests')).toEqual([[200, 0]]);
  });

  it('names the list that could not be read and keeps the others', async () => {
    const { db } = database(({ sql }) => {
      if (sql.includes('from "people"')) return PERSON_ROW;
      if (sql.includes('from "space_quest_milestones"')) {
        throw new Error('connection lost');
      }
      if (sql.includes('from "space_quest_task_assignees"')) {
        return [taskRow(1)];
      }
      return [];
    });

    const directory = await getMemberHomeAdventureDirectory(
      { personId: 5 },
      { db },
    );

    expect(directory?.failed).toEqual(['milestones']);
    expect(directory?.milestones).toEqual([]);
    expect(directory?.tasks.map((task) => task.id)).toEqual([1]);
  });

  it('is empty for a person in no space, without asking for lists', async () => {
    chain.spaces = [];
    const { db, queries } = database(({ sql }) =>
      sql.includes('from "people"') ? PERSON_ROW : [],
    );

    expect(
      await getMemberHomeAdventureDirectory({ personId: 5 }, { db }),
    ).toEqual({ quests: [], milestones: [], tasks: [], failed: [] });
    expect(queries).toHaveLength(1);
  });

  it('is null when the person does not exist', async () => {
    const { db } = database(() => []);

    expect(
      await getMemberHomeAdventureDirectory({ personId: 5 }, { db }),
    ).toBeNull();
  });
});
