import { timestamp } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const commonDateFields = {
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
};

/** A closed list as SQL literals, for a CHECK constraint (`col IN (...)`). */
export const sqlLiteralList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value.replace(/'/g, "''")}'`).join(', '));
