import { InferInsertModel, InferSelectModel, sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { people } from './people';

/**
 * The stored states of an app operation (#3010). `expired` and `unknown` are never stored: they
 * are read from the row and the clock (`readOperationStatus` in core).
 */
export const APP_OPERATION_STATUSES = [
  'pending',
  'signing',
  'submitted',
  'confirmed',
  'rejected',
  'failed',
] as const;

export type AppOperationStatus = (typeof APP_OPERATION_STATUSES)[number];

/** The operation types the flow knows; each is added with all of its side effects. */
export const APP_OPERATION_TYPES = ['space.create'] as const;

export type AppOperationType = (typeof APP_OPERATION_TYPES)[number];

/**
 * What a `space.create` produced: the Space row and its on-chain id once confirmed. A failed
 * operation whose Space exists on chain but could not be saved keeps the on-chain id only.
 */
export type AppOperationResult = {
  spaceId: number | null;
  spaceSlug: string | null;
  web3SpaceId: number;
};

/**
 * An operation an app prepared for a person, which the person approves and signs on a Hypha page
 * (#3010). It lives in the database of the app's channel, next to the rows it produces, so the
 * write that ends it and the row it creates commit together.
 */
export const appOperations = pgTable(
  'app_operations',
  {
    /** Opaque, unguessable: part of the approval link. */
    id: text('id').primaryKey(),
    /** The app that prepared it (the token's client id). */
    clientId: text('client_id').notNull(),
    /** The person, as this channel's database knows them (a local id). */
    personId: integer('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    type: text('type').$type<AppOperationType>().notNull(),
    /** The validated input, with defaults applied: the only source of what is signed. */
    input: jsonb('input').$type<Record<string, unknown>>().notNull(),
    /** The app's `Idempotency-Key`, unique per app and person. */
    idempotencyKey: text('idempotency_key').notNull(),
    /** Hash of type and input as sent, to tell a replay from a different body under one key. */
    requestHash: text('request_hash').notNull(),
    status: text('status').$type<AppOperationStatus>().notNull(),
    /**
     * Until when a pending operation can be approved, a signing one is waited for, and a submitted
     * one counts as open (24 hours from the approval).
     */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    /** The user operation hash the wallet returned: a lookup handle, never proof. */
    userOpHash: text('user_op_hash'),
    /** Not unique: one transaction can carry several people's user operations. */
    txHash: text('tx_hash'),
    /** The next block to look for the user operation in; null before the first search. */
    searchBlock: bigint('search_block', { mode: 'number' }),
    /** When it was last compared with the chain; null before the first time. */
    checkedAt: timestamp('checked_at', { withTimezone: true }),
    result: jsonb('result').$type<AppOperationResult>(),
    errorCode: text('error_code'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('app_operations_idempotency_unique').on(
      table.clientId,
      table.personId,
      table.idempotencyKey,
    ),
    uniqueIndex('app_operations_confirmed_user_op_unique')
      .on(table.userOpHash)
      .where(sql`${table.status} = 'confirmed'`),
    index('app_operations_open_idx').on(
      table.clientId,
      table.personId,
      table.type,
      table.status,
    ),
    index('app_operations_person_created_idx').on(
      table.personId,
      table.createdAt.desc(),
    ),
    check(
      'app_operations_status_check',
      sql`${table.status} in ('pending', 'signing', 'submitted', 'confirmed', 'rejected', 'failed')`,
    ),
    check('app_operations_type_check', sql`${table.type} in ('space.create')`),
  ],
).enableRLS();

export type AppOperation = InferSelectModel<typeof appOperations>;
export type NewAppOperation = InferInsertModel<typeof appOperations>;
