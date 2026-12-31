import { describe, expect, it, vi } from 'vitest';
import { QueryBuilder } from 'drizzle-orm/pg-core';

vi.mock('server-only', () => ({}));

import { listSpaceCoreContributorLatestUpdateTimes } from '../queries';

type SelectFields = Parameters<QueryBuilder['select']>[0];

/**
 * Stands in for the database: builds each query with the real query builder,
 * records the SQL it would send, and answers with `rows`.
 */
function recordingDb(rows: unknown[]) {
  const sent: { sql: string; params: unknown[] }[] = [];
  const db = {
    select: (fields: SelectFields) => {
      const selected = new QueryBuilder().select(fields);
      return {
        from: (table: Parameters<typeof selected.from>[0]) => {
          const scoped = selected.from(table);
          return {
            where: (condition: Parameters<typeof scoped.where>[0]) => {
              const filtered = scoped.where(condition);
              return {
                groupBy: async (
                  ...columns: Parameters<typeof filtered.groupBy>
                ) => {
                  sent.push(filtered.groupBy(...columns).toSQL());
                  return rows;
                },
              };
            },
          };
        },
      };
    },
  };
  return { db: db as never, sent };
}

describe('listSpaceCoreContributorLatestUpdateTimes', () => {
  it('reads the newest update of every person in the space with one grouped query', async () => {
    const { db, sent } = recordingDb([
      { personId: 11, latestUpdateAt: new Date('2026-06-15T10:00:00.000Z') },
      { personId: 12, latestUpdateAt: new Date('2026-06-14T08:30:00.000Z') },
      { personId: 13, latestUpdateAt: new Date('2026-06-01T00:00:00.000Z') },
    ]);

    const times = await listSpaceCoreContributorLatestUpdateTimes(
      { spaceId: 987_654 },
      { db },
    );

    expect(times).toEqual({
      11: '2026-06-15T10:00:00.000Z',
      12: '2026-06-14T08:30:00.000Z',
      13: '2026-06-01T00:00:00.000Z',
    });
    // Three people, still one read: never one query per contributor.
    expect(sent).toHaveLength(1);
    const query = sent[0];
    expect(query?.sql).toMatch(/max\("created_at"\)/);
    expect(query?.sql).toMatch(/from "space_core_contributor_updates"/);
    // Scoped to the one space, newest time per person.
    expect(query?.sql).toMatch(/"space_id" = \$1/);
    expect(query?.params).toEqual([987_654]);
    expect(query?.sql).toMatch(/group by \S*"person_id"$/);
  });

  it('returns no entry for anyone when the space has no updates', async () => {
    const { db, sent } = recordingDb([]);
    await expect(
      listSpaceCoreContributorLatestUpdateTimes({ spaceId: 1 }, { db }),
    ).resolves.toEqual({});
    expect(sent).toHaveLength(1);
  });

  it('leaves out a person whose time is missing or unreadable', async () => {
    const { db } = recordingDb([
      { personId: 21, latestUpdateAt: null },
      { personId: 22, latestUpdateAt: new Date('not-a-date') },
      { personId: 23, latestUpdateAt: '2026-06-15T10:00:00.000Z' },
    ]);
    const times = await listSpaceCoreContributorLatestUpdateTimes(
      { spaceId: 1 },
      { db },
    );
    expect(times).toEqual({ 23: '2026-06-15T10:00:00.000Z' });
    expect(times).not.toHaveProperty('21');
    expect(times).not.toHaveProperty('22');
  });
});
