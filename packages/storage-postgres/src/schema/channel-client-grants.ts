import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { InferInsertModel, InferSelectModel, sql } from 'drizzle-orm';
import { channels } from './channels';
import { people } from './people';
import { sqlLiteralList } from './shared';

/** Closed list; a new status needs a migration that widens the CHECK. */
export const CHANNEL_GRANT_STATUSES = [
  'pending',
  'active',
  'suspended',
  'revoked',
] as const;
export type ChannelGrantStatus = (typeof CHANNEL_GRANT_STATUSES)[number];

/**
 * Every scope a grant's ceiling may hold: the authorization server's vocabulary
 * (`AUTH_SERVER_SCOPES`, tied by a test). A new scope needs a migration that widens the CHECK
 * (0115 set it; 0125 added `spaces:create`; 0129 added `compass:write`;
 * 0131 added `pipeline:write`; 0144 added `core-contributors:write`;
 * 0146 added `proposals:write`).
 */
export const CHANNEL_GRANT_CEILING_SCOPES = [
  'spaces:read',
  'agreements:vote',
  'signals:write',
  'quests:write',
  'spaces:create',
  'compass:write',
  'pipeline:write',
  'core-contributors:write',
  'proposals:write',
  'offline_access',
] as const;

/**
 * Which clients a channel allows (#2781 PR 3b, K145): one row per (channel, client), with a scope
 * ceiling and a status. A client's own channel (its profile's) has a row like any other channel.
 * `client_id` has no foreign key to the authorization server's tables on purpose (a channel may
 * allow a client before its first connection; reconcile reports orphans). RLS is on with no
 * policies: never member-facing. Written only by the files a guard test lists.
 */
export const channelClientGrants = pgTable(
  'channel_client_grants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'restrict' }),
    clientId: text('client_id').notNull(),
    scopeCeiling: text('scope_ceiling').array().notNull(),
    status: text('status')
      .$type<ChannelGrantStatus>()
      .notNull()
      .default('pending'),
    requestedByPersonId: integer('requested_by_person_id').references(
      () => people.id,
      { onDelete: 'set null' },
    ),
    approvedByPersonId: integer('approved_by_person_id').references(
      () => people.id,
      { onDelete: 'set null' },
    ),
    /** The channel's own label for the connection; never a secret. */
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    unique('channel_client_grants_channel_client_unique').on(
      table.channelId,
      table.clientId,
    ),
    index('channel_client_grants_client_id_idx').on(table.clientId),
    check(
      'channel_client_grants_client_id_check',
      sql`length(${table.clientId}) BETWEEN 1 AND 255`,
    ),
    check(
      'channel_client_grants_status_check',
      sql`${table.status} IN (${sqlLiteralList(CHANNEL_GRANT_STATUSES)})`,
    ),
    check(
      'channel_client_grants_scope_ceiling_check',
      sql`cardinality(${table.scopeCeiling}) > 0 AND 'spaces:read' = ANY (${
        table.scopeCeiling
      }) AND ${table.scopeCeiling} <@ ARRAY[${sqlLiteralList(
        CHANNEL_GRANT_CEILING_SCOPES,
      )}]::text[]`,
    ),
    check(
      'channel_client_grants_note_check',
      sql`${table.note} IS NULL OR length(${table.note}) <= 500`,
    ),
  ],
).enableRLS();

export type ChannelClientGrant = InferSelectModel<typeof channelClientGrants>;
export type NewChannelClientGrant = InferInsertModel<
  typeof channelClientGrants
>;
