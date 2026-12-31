import { InferInsertModel, InferSelectModel, sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { channels } from './channels';

/** `reserved`: held for an app operation the person approved. `owned`: a Space has it. */
export const SPACE_SLUG_STATES = ['reserved', 'owned'] as const;
export type SpaceSlugState = (typeof SPACE_SLUG_STATES)[number];

/**
 * The Space-to-channel index (#2784): slugs are unique across all channels, and this table in the
 * platform database is the one place they are taken. Matched exactly as stored.
 *
 * - Hypha's own Spaces are written by a trigger on `spaces` (migration 0133), in the transaction
 *   that writes the Space: no code path can miss it.
 * - Another channel's slugs are reserved and claimed by the app operation flow, before the
 *   channel's own database is written (`space-index` in core).
 *
 * The migrations run in every database, so a channel's database has these tables and the trigger
 * too. Only the platform's are read.
 */
export const spaceSlugs = pgTable(
  'space_slugs',
  {
    slug: text('slug').primaryKey(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'restrict' }),
    state: text('state').$type<SpaceSlugState>().notNull(),
    /** The on-chain Space that has the slug; null while reserved, and for old rows without one. */
    web3SpaceId: integer('web3_space_id'),
    /** The app operation the slug was reserved for (in the channel's database). */
    operationId: text('operation_id'),
    /** The person it was reserved for (`people.sub`), who may take it again for a new try. */
    reservedForSub: text('reserved_for_sub'),
    /** From when that person may take it for another operation. */
    retryFrom: timestamp('retry_from', { withTimezone: true }),
    /** From when anyone may take it. Every reservation has one; an owned slug has none. */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('space_slugs_web3_space_id_idx').on(table.web3SpaceId),
    check(
      'space_slugs_state_check',
      sql`(${table.state} = 'owned' and ${table.expiresAt} is null) or (${table.state} = 'reserved' and ${table.operationId} is not null and ${table.expiresAt} is not null)`,
    ),
  ],
).enableRLS();

/**
 * Which channel owns an on-chain Space (#2784): one row per on-chain id, so one Space cannot be
 * recorded in two channels. Several rows of one channel with the same id share the entry. A
 * transfer (not built) updates the row.
 */
export const spaceOwners = pgTable('space_owners', {
  web3SpaceId: integer('web3_space_id').primaryKey(),
  channelId: uuid('channel_id')
    .notNull()
    .references(() => channels.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
}).enableRLS();

export type SpaceSlug = InferSelectModel<typeof spaceSlugs>;
export type NewSpaceSlug = InferInsertModel<typeof spaceSlugs>;
export type SpaceOwner = InferSelectModel<typeof spaceOwners>;
