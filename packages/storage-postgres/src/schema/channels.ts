import {
  boolean,
  check,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { InferInsertModel, InferSelectModel, sql } from 'drizzle-orm';
import { people } from './people';
import { sqlLiteralList } from './shared';

/**
 * The Hypha channel: written by migration 0108 with this fixed id, the same in every environment.
 * Other tables, grants and a later token claim refer to a channel by id, never by slug.
 */
export const HYPHA_CHANNEL_ID = '8bab779e-6b85-41e9-b62b-b39bfcebebc5';
export const HYPHA_CHANNEL_SLUG = 'hypha';

/** Closed list; a new status needs a migration that widens the CHECK. */
export const CHANNEL_STATUSES = [
  'pending',
  'active',
  'suspended',
  'revoked',
] as const;
export type ChannelStatus = (typeof CHANNEL_STATUSES)[number];

/** Lowercase letters, digits and hyphens, 2 to 63 characters, not starting with a hyphen. */
export const CHANNEL_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/;

/** No channel may have these slugs: in a request, `all` means every channel (#2785). */
export const RESERVED_CHANNEL_SLUGS = ['all'] as const;

/**
 * A channel is a tenant of the platform (Hypha, a white-label partner): it owns its data source,
 * its spaces and, later, its sharing (#2781, #2785). Clients belong to a channel through
 * `client_profiles`. A channel starts `pending` and is activated once it has an active source.
 *
 * The slug is the handle in ops, logs and the directory; it does not change once the channel has
 * left `pending` (enforced by the ops commands that write channels, not by the database).
 * RLS is on with no policies: never member-facing.
 */
export const channels = pgTable(
  'channels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull(),
    displayName: text('display_name').notNull(),
    /** The person accountable for the tenant; none for Hypha. */
    ownerPersonId: integer('owner_person_id').references(() => people.id, {
      onDelete: 'set null',
    }),
    status: text('status').$type<ChannelStatus>().notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    /**
     * Whether the channel's signal votes are also recorded on chain (the Signals contract). On
     * by default: a channel opts out. Votes made while it is off are not added later.
     */
    publishVotesOnChain: boolean('publish_votes_onchain')
      .notNull()
      .default(true),
  },
  (table) => [
    unique('channels_slug_unique').on(table.slug),
    check(
      'channels_slug_check',
      sql`${table.slug} ~ ${sql.raw(`'${CHANNEL_SLUG_PATTERN.source}'`)}`,
    ),
    check(
      'channels_slug_reserved_check',
      sql`${table.slug} NOT IN (${sqlLiteralList(RESERVED_CHANNEL_SLUGS)})`,
    ),
    check(
      'channels_display_name_check',
      sql`length(btrim(${table.displayName})) BETWEEN 1 AND 120`,
    ),
    check(
      'channels_status_check',
      sql`${table.status} IN (${sqlLiteralList(CHANNEL_STATUSES)})`,
    ),
  ],
).enableRLS();

export type Channel = InferSelectModel<typeof channels>;
export type NewChannel = InferInsertModel<typeof channels>;
