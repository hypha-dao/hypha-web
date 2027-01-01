import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

import type { DatabaseInstance } from '../../../common/server/types';
import { defaultHomeLayout } from '../../home-layout';
import {
  isMissingHomeLayoutColumn,
  readPersonHomeLayout,
  savePersonHomeLayout,
} from '../home-layout';

const PERSON_ID = 987_654_321;
const dialect = new PgDialect();

/** A database that answers every query with `result`, or fails with it. */
function fakeDb(result: unknown, { fails = false } = {}) {
  const execute = vi.fn<[SQL], Promise<unknown>>(async () => {
    if (fails) throw result;
    return result;
  });
  const queries = () =>
    execute.mock.calls.map(([query]) => dialect.sqlToQuery(query));
  return { db: { execute } as unknown as DatabaseInstance, execute, queries };
}

function missingColumnError() {
  return Object.assign(
    new Error('column "home_layout" of relation "people" does not exist'),
    { code: '42703' },
  );
}

describe('isMissingHomeLayoutColumn', () => {
  it('recognises the missing column from the driver', () => {
    expect(isMissingHomeLayoutColumn(missingColumnError())).toBe(true);
  });

  it('recognises a missing column wrapped by drizzle', () => {
    const wrapped = new Error('Failed query: select home_layout from people', {
      cause: missingColumnError(),
    });
    expect(isMissingHomeLayoutColumn(wrapped)).toBe(true);
  });

  it('recognises it by the message alone, with no error code', () => {
    expect(
      isMissingHomeLayoutColumn(
        new Error('column "home_layout" does not exist'),
      ),
    ).toBe(true);
    expect(
      isMissingHomeLayoutColumn('column people.home_layout does not exist'),
    ).toBe(true);
  });

  it('recognises it by the undefined-column code alone, as text or as a number', () => {
    expect(
      isMissingHomeLayoutColumn(
        Object.assign(new Error('undefined column home_layout'), {
          code: '42703',
        }),
      ),
    ).toBe(true);
    expect(
      isMissingHomeLayoutColumn(
        Object.assign(new Error('undefined column home_layout'), {
          code: 42703,
        }),
      ),
    ).toBe(true);
  });

  it('reads the code and the column from different links of the cause chain', () => {
    const wrapped = new Error('Failed query: select home_layout from people', {
      cause: { code: '42703' },
    });
    expect(isMissingHomeLayoutColumn(wrapped)).toBe(true);
  });

  it('does not treat another missing column as this one', () => {
    expect(
      isMissingHomeLayoutColumn(
        Object.assign(
          new Error(
            'column "primary_orientation" of relation "people" does not exist',
          ),
          { code: '42703' },
        ),
      ),
    ).toBe(false);
  });

  it('does not treat other database failures as a missing column', () => {
    expect(
      isMissingHomeLayoutColumn(new Error('connection string is missing')),
    ).toBe(false);
    expect(
      isMissingHomeLayoutColumn(
        new Error('Failed query: select home_layout from people', {
          cause: Object.assign(new Error('terminating connection'), {
            code: '57P01',
          }),
        }),
      ),
    ).toBe(false);
    expect(
      isMissingHomeLayoutColumn(
        Object.assign(new Error('permission denied for column home_layout'), {
          code: '42501',
        }),
      ),
    ).toBe(false);
  });

  it('is false for anything that is not an error about the column', () => {
    for (const value of [null, undefined, '', 0, 42703, true, {}, []]) {
      expect(isMissingHomeLayoutColumn(value)).toBe(false);
    }
    expect(isMissingHomeLayoutColumn('home_layout')).toBe(false);
    expect(isMissingHomeLayoutColumn({ code: '42703' })).toBe(false);
  });

  it('stops on a cause chain that loops', () => {
    const first = new Error('Failed query: select home_layout from people');
    const second = new Error('terminating connection', { cause: first });
    first.cause = second;
    expect(isMissingHomeLayoutColumn(first)).toBe(false);

    const loop = missingColumnError();
    loop.cause = loop;
    expect(isMissingHomeLayoutColumn(loop)).toBe(true);
  });
});

describe('readPersonHomeLayout', () => {
  const saved = {
    order: [
      'calls',
      'waiting-on-you',
      'my-adventures',
      'my-drafts',
      'relevant-signals',
      'spaces-for-you',
      'my-wallet',
      'across-the-platform',
    ],
    hidden: ['my-adventures'],
    rail: [],
    hiddenMobile: ['calls'],
  };

  it('answers null when the column does not exist yet, without throwing', async () => {
    const { db, execute } = fakeDb(missingColumnError(), { fails: true });
    await expect(readPersonHomeLayout(PERSON_ID, { db })).resolves.toBeNull();
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('answers null for a missing column wrapped by drizzle', async () => {
    const { db } = fakeDb(
      new Error('Failed query: select home_layout from people', {
        cause: missingColumnError(),
      }),
      { fails: true },
    );
    await expect(readPersonHomeLayout(PERSON_ID, { db })).resolves.toBeNull();
  });

  it('lets any other database failure through', async () => {
    const failure = Object.assign(new Error('terminating connection'), {
      code: '57P01',
    });
    const { db } = fakeDb(failure, { fails: true });
    await expect(readPersonHomeLayout(PERSON_ID, { db })).rejects.toBe(failure);
  });

  it('reads the layout of that person only', async () => {
    const { db, queries } = fakeDb([{ home_layout: saved }]);
    await readPersonHomeLayout(PERSON_ID, { db });
    const [query] = queries();
    expect(query?.sql).toContain('home_layout');
    expect(query?.params).toEqual([PERSON_ID]);
  });

  it('returns a saved layout, from either result shape of the driver', async () => {
    const asArray = fakeDb([{ home_layout: saved }]);
    await expect(
      readPersonHomeLayout(PERSON_ID, { db: asArray.db }),
    ).resolves.toEqual(saved);
    const asRows = fakeDb({ rows: [{ home_layout: saved }] });
    await expect(
      readPersonHomeLayout(PERSON_ID, { db: asRows.db }),
    ).resolves.toEqual(saved);
  });

  it('reads a layout the driver returned as JSON text', async () => {
    const { db } = fakeDb([{ home_layout: JSON.stringify(saved) }]);
    await expect(readPersonHomeLayout(PERSON_ID, { db })).resolves.toEqual(
      saved,
    );
  });

  it('keeps a layout saved under the earlier default as the person saved it', async () => {
    // Saved when Across the platform was on by default and the spaces widget
    // came after Latest signals. Only the default has changed since.
    const earlier = {
      order: [
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
        'spaces-for-you',
        'my-wallet',
        'calls',
        'across-the-platform',
      ],
      hidden: ['my-drafts'],
      rail: ['my-wallet', 'calls', 'across-the-platform'],
      hiddenMobile: [],
    };
    const { db } = fakeDb([{ home_layout: earlier }]);
    await expect(readPersonHomeLayout(PERSON_ID, { db })).resolves.toEqual(
      earlier,
    );
  });

  it('answers null for a person who never saved one: Home shows the default', async () => {
    const { db } = fakeDb([{ home_layout: null }]);
    await expect(readPersonHomeLayout(PERSON_ID, { db })).resolves.toBeNull();
  });

  it('normalizes a stored value that is partly garbage', async () => {
    const { db } = fakeDb([
      {
        home_layout: {
          order: ['calls', 'waiting-on-you', 'your-spaces', 'calls'],
          hidden: 5,
          rail: 'calls',
          hiddenMobile: [null, 'my-adventures', { key: 'calls' }],
          personId: 987_654_322,
        },
      },
    ]);
    const layout = await readPersonHomeLayout(PERSON_ID, { db });
    expect(layout).toEqual({
      order: [
        'spaces-for-you',
        'my-wallet',
        'calls',
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
        'across-the-platform',
      ],
      // Unreadable, so never saved: what is off by default.
      hidden: ['across-the-platform'],
      rail: ['my-wallet', 'calls', 'across-the-platform'],
      hiddenMobile: ['my-adventures'],
    });
    expect(layout).not.toHaveProperty('personId');
  });

  it('adds My wallet, in the rail above Calls, to a layout saved before it existed', async () => {
    const { db } = fakeDb([
      {
        home_layout: {
          order: [
            'waiting-on-you',
            'relevant-signals',
            'my-adventures',
            'calls',
            'across-the-platform',
          ],
          hidden: ['across-the-platform'],
          rail: ['calls', 'across-the-platform'],
          hiddenMobile: ['calls'],
        },
      },
    ]);
    expect(await readPersonHomeLayout(PERSON_ID, { db })).toEqual({
      order: [
        'spaces-for-you',
        'waiting-on-you',
        'relevant-signals',
        'my-adventures',
        'my-drafts',
        'my-wallet',
        'calls',
        'across-the-platform',
      ],
      hidden: ['across-the-platform'],
      rail: ['calls', 'across-the-platform', 'my-wallet'],
      hiddenMobile: ['calls'],
    });
  });

  it.each([
    ['no row', []],
    ['no rows in a result object', { rows: [] }],
    ['a result with no rows field', {}],
    ['a result that is not a list', null],
    ['a row that is not an object', ['calls']],
    ['a row without the column', [{}]],
    ['a null layout', [{ home_layout: null }]],
    ['an empty layout', [{ home_layout: {} }]],
    ['an empty layout as JSON text', [{ home_layout: '{}' }]],
    ['JSON null as text', [{ home_layout: 'null' }]],
    ['text that is not JSON', [{ home_layout: '{order:' }]],
    ['a JSON string', [{ home_layout: '"calls"' }]],
    ['a number', [{ home_layout: 42 }]],
    ['a list', [{ home_layout: ['calls'] }]],
  ])('answers null for %s: nothing was ever saved', async (_label, result) => {
    const { db } = fakeDb(result);
    await expect(readPersonHomeLayout(PERSON_ID, { db })).resolves.toBeNull();
  });
});

describe('savePersonHomeLayout', () => {
  it('answers null when no row was updated: no such person', async () => {
    const layout = { hidden: ['calls'] };
    const asArray = fakeDb([]);
    await expect(
      savePersonHomeLayout({ personId: PERSON_ID, layout }, { db: asArray.db }),
    ).resolves.toBeNull();
    const asRows = fakeDb({ rows: [] });
    await expect(
      savePersonHomeLayout({ personId: PERSON_ID, layout }, { db: asRows.db }),
    ).resolves.toBeNull();
    const reset = fakeDb([]);
    await expect(
      savePersonHomeLayout(
        { personId: PERSON_ID, layout: null },
        { db: reset.db },
      ),
    ).resolves.toBeNull();
  });

  it('stores and returns the normalized layout, whatever was sent', async () => {
    const { db, queries } = fakeDb([{ id: PERSON_ID }]);
    const normalized = {
      order: [
        'spaces-for-you',
        'my-wallet',
        'calls',
        'waiting-on-you',
        'my-adventures',
        'my-drafts',
        'relevant-signals',
        'across-the-platform',
      ],
      // Across the platform was not in the order sent: off, as by default.
      hidden: ['calls', 'across-the-platform'],
      rail: ['waiting-on-you', 'across-the-platform'],
      hiddenMobile: ['my-adventures'],
    };
    await expect(
      savePersonHomeLayout(
        {
          personId: PERSON_ID,
          layout: {
            order: ['calls', 'waiting-on-you', 'your-spaces', 'calls'],
            hidden: ['calls'],
            rail: ['waiting-on-you'],
            hiddenMobile: ['calls', 'my-adventures'],
          },
        },
        { db },
      ),
    ).resolves.toEqual(normalized);

    const [query, ...more] = queries();
    expect(more).toEqual([]);
    expect(query?.sql).toContain('home_layout');
    expect(query?.params).toHaveLength(2);
    expect(JSON.parse(query?.params[0] as string)).toEqual(normalized);
    expect(query?.params[1]).toBe(PERSON_ID);
  });

  it('fills a partial layout with the defaults before storing it', async () => {
    const { db, queries } = fakeDb({ rows: [{ id: PERSON_ID }] });
    const expected = { ...defaultHomeLayout(), rail: [] };
    await expect(
      savePersonHomeLayout(
        { personId: PERSON_ID, layout: { rail: [] } },
        { db },
      ),
    ).resolves.toEqual(expected);
    expect(JSON.parse(queries()[0]?.params[0] as string)).toEqual(expected);
  });

  it('stores null for a reset and returns the default layout', async () => {
    const { db, queries } = fakeDb([{ id: PERSON_ID }]);
    await expect(
      savePersonHomeLayout({ personId: PERSON_ID, layout: null }, { db }),
    ).resolves.toEqual(defaultHomeLayout());
    expect(queries()[0]?.params).toEqual([null, PERSON_ID]);
  });

  it('lets a database failure through', async () => {
    const failure = Object.assign(new Error('terminating connection'), {
      code: '57P01',
    });
    const { db } = fakeDb(failure, { fails: true });
    await expect(
      savePersonHomeLayout({ personId: PERSON_ID, layout: null }, { db }),
    ).rejects.toBe(failure);
  });
});
