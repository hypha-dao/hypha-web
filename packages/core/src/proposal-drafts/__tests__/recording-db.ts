import { drizzle } from 'drizzle-orm/pg-proxy';

export type Sent = { sql: string; params: unknown[] };

/**
 * Stands in for the database. Queries are built by the real query builder and "sent" here: each
 * statement is recorded with its parameters and answered by `answer` (rows as the driver returns
 * them: one array per row, in the order the statement selects its columns).
 */
export function recordingDb(
  answer: (statement: Sent) => unknown[][] = () => [],
) {
  const sent: Sent[] = [];
  const proxy = drizzle(async (sql, params) => {
    const statement = { sql, params };
    sent.push(statement);
    return { rows: answer(statement) };
  });
  // The proxy driver has no transactions; the statements inside one are what is checked.
  const db = Object.assign(proxy, {
    transaction: async (run: (tx: typeof proxy) => Promise<unknown>) =>
      run(proxy),
  });
  return { db: db as never, sent };
}

/** A draft row joined to its space, in the order the store selects it. */
export function draftRow(over: {
  id?: number;
  spaceId?: number;
  spaceSlug?: string;
  spaceTitle?: string;
  proposalType?: string;
  title?: string;
  createdAt?: string;
  updatedAt?: string;
  payload?: Record<string, unknown>;
}): unknown[] {
  const row: unknown[] = [
    over.id ?? 1,
    over.spaceId ?? 3,
    over.spaceSlug ?? 'sandbox',
    over.spaceTitle ?? 'Sandbox',
    over.proposalType ?? 'deploy-funds',
    over.title ?? 'Fund the garden',
    over.createdAt ?? '2026-12-01 09:00:00',
    over.updatedAt ?? '2026-12-02 09:00:00',
  ];
  if (over.payload !== undefined) row.push(over.payload);
  return row;
}

/** A `proposal_drafts` row as `RETURNING *` gives it (table column order). */
export function tableRow(over: {
  id?: number;
  spaceId?: number;
  authorPersonId?: number;
  proposalType?: string;
  title?: string;
  payload?: Record<string, unknown>;
}): unknown[] {
  return [
    over.id ?? 1,
    over.spaceId ?? 3,
    over.authorPersonId ?? 7,
    over.proposalType ?? 'deploy-funds',
    over.title ?? 'Fund the garden',
    over.payload ?? {},
    '2026-12-01 09:00:00',
    '2026-12-02 09:00:00',
  ];
}
