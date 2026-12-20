import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { InferInsertModel, InferSelectModel, sql } from 'drizzle-orm';
import { channels } from './channels';
import { sqlLiteralList } from './shared';

/** Closed list, for shares and inclusions; a new status needs a migration that widens both CHECKs. */
export const CHANNEL_SHARE_STATUSES = ['active', 'ended'] as const;
export type ChannelShareStatus = (typeof CHANNEL_SHARE_STATUSES)[number];

/** The one ceiling a share may have for now (migration 0135); writes (#2805) widen the CHECK. */
export const CHANNEL_SHARE_CEILING_SCOPES = ['spaces:read'] as const;

/**
 * Sharing between whole channels (#2785) is two rows, one per side: the sharing channel's in
 * `channel_shares` and the receiving channel's in `channel_inclusions`. They are separate tables
 * so that a command for one side never changes the other's row. A pair has an effect only while
 * both rows and both channels are active; each Space's own settings then decide what appears.
 * RLS is on with no policies: never member-facing. Written by the ops commands only.
 */

/** `channelId` shares its Spaces with `sharedWithChannelId`, up to the scope ceiling. */
export const channelShares = pgTable(
  'channel_shares',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'restrict' }),
    sharedWithChannelId: uuid('shared_with_channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'restrict' }),
    scopeCeiling: text('scope_ceiling').array().notNull(),
    status: text('status')
      .$type<ChannelShareStatus>()
      .notNull()
      .default('active'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (table) => [
    unique('channel_shares_pair_unique').on(
      table.channelId,
      table.sharedWithChannelId,
    ),
    index('channel_shares_shared_with_channel_id_idx').on(
      table.sharedWithChannelId,
    ),
    check(
      'channel_shares_not_self_check',
      sql`${table.channelId} <> ${table.sharedWithChannelId}`,
    ),
    check(
      'channel_shares_status_check',
      sql`${table.status} IN (${sqlLiteralList(CHANNEL_SHARE_STATUSES)})`,
    ),
    check(
      'channel_shares_scope_ceiling_check',
      sql`${table.scopeCeiling} = ARRAY[${sqlLiteralList(
        CHANNEL_SHARE_CEILING_SCOPES,
      )}]::text[]`,
    ),
  ],
).enableRLS();

/** `channelId` shows the Spaces of `includedChannelId` in all of its apps. */
export const channelInclusions = pgTable(
  'channel_inclusions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'restrict' }),
    includedChannelId: uuid('included_channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'restrict' }),
    status: text('status')
      .$type<ChannelShareStatus>()
      .notNull()
      .default('active'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (table) => [
    unique('channel_inclusions_pair_unique').on(
      table.channelId,
      table.includedChannelId,
    ),
    index('channel_inclusions_included_channel_id_idx').on(
      table.includedChannelId,
    ),
    check(
      'channel_inclusions_not_self_check',
      sql`${table.channelId} <> ${table.includedChannelId}`,
    ),
    check(
      'channel_inclusions_status_check',
      sql`${table.status} IN (${sqlLiteralList(CHANNEL_SHARE_STATUSES)})`,
    ),
  ],
).enableRLS();

export type ChannelShare = InferSelectModel<typeof channelShares>;
export type NewChannelShare = InferInsertModel<typeof channelShares>;
export type ChannelInclusion = InferSelectModel<typeof channelInclusions>;
export type NewChannelInclusion = InferInsertModel<typeof channelInclusions>;
