import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { InferInsertModel, InferSelectModel, sql } from 'drizzle-orm';
import { channels } from './channels';
import { people } from './people';
import { sqlLiteralList } from './shared';

/** Closed list; a new kind needs a migration that widens the CHECK. */
export const CLIENT_PROFILE_KINDS = [
  'first_party',
  'integrator',
  'mcp_host',
  'white_label',
] as const;
export type ClientProfileKind = (typeof CLIENT_PROFILE_KINDS)[number];

/** Closed list; a new status needs a migration that widens the CHECK. */
export const CLIENT_PROFILE_STATUSES = [
  'pending',
  'active',
  'suspended',
  'revoked',
] as const;
export type ClientProfileStatus = (typeof CLIENT_PROFILE_STATUSES)[number];

/**
 * Hypha's record of one authorization-server OAuth client (`client_id`): which channel it
 * belongs to, what kind of client it is, who owns it and whether it may be used (#2781).
 *
 * The AS owns the OAuth client row; there is deliberately no foreign key to its tables (a
 * reconcile check keeps the two in step). RLS is on with no policies: never member-facing.
 */
export const clientProfiles = pgTable(
  'client_profiles',
  {
    clientId: text('client_id').primaryKey(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'restrict' }),
    kind: text('kind').$type<ClientProfileKind>().notNull(),
    displayName: text('display_name').notNull(),
    ownerPersonId: integer('owner_person_id').references(() => people.id, {
      onDelete: 'set null',
    }),
    contactEmail: text('contact_email'),
    description: text('description'),
    status: text('status')
      .$type<ClientProfileStatus>()
      .notNull()
      .default('pending'),
    allowedOrigins: text('allowed_origins')
      .array()
      .notNull()
      .default(sql`'{}'`),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    index('client_profiles_channel_id_idx').on(table.channelId),
    check(
      'client_profiles_client_id_check',
      sql`length(${table.clientId}) BETWEEN 1 AND 255`,
    ),
    check(
      'client_profiles_display_name_check',
      sql`length(btrim(${table.displayName})) BETWEEN 1 AND 120`,
    ),
    check(
      'client_profiles_kind_check',
      sql`${table.kind} IN (${sqlLiteralList(CLIENT_PROFILE_KINDS)})`,
    ),
    check(
      'client_profiles_status_check',
      sql`${table.status} IN (${sqlLiteralList(CLIENT_PROFILE_STATUSES)})`,
    ),
  ],
).enableRLS();

export type ClientProfile = InferSelectModel<typeof clientProfiles>;
export type NewClientProfile = InferInsertModel<typeof clientProfiles>;
