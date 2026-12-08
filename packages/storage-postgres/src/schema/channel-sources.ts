import {
  check,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { InferInsertModel, InferSelectModel, sql } from 'drizzle-orm';
import { channels } from './channels';
import { sqlLiteralList } from './shared';

/** Closed lists; a new value needs a migration that widens the CHECK. */
export const CHANNEL_SOURCE_TYPES = ['postgres'] as const;
export type ChannelSourceType = (typeof CHANNEL_SOURCE_TYPES)[number];

/** L0 = the platform-shared database (Hypha only), L1 = the channel's own, L2 = handed over. */
export const CHANNEL_SOURCE_LEVELS = ['L0', 'L1', 'L2'] as const;
export type ChannelSourceLevel = (typeof CHANNEL_SOURCE_LEVELS)[number];

export const CHANNEL_SOURCE_PROVIDERS = ['neon'] as const;
export type ChannelSourceProvider = (typeof CHANNEL_SOURCE_PROVIDERS)[number];

export const CHANNEL_SOURCE_STATUSES = [
  'provisioning',
  'active',
  'suspended',
  'retired',
] as const;
export type ChannelSourceStatus = (typeof CHANNEL_SOURCE_STATUSES)[number];

/** Schemes a `secret_ref` may use: `env:<variable name>` or `enc:<encrypted reference>`. */
export const SECRET_REF_SCHEMES = ['env', 'enc'] as const;
export type SecretRefScheme = (typeof SECRET_REF_SCHEMES)[number];

export const DEFAULT_SOURCE_ENVIRONMENT = 'production';

/**
 * What a source is for (#2781 PR 4, K146): `main` holds the channel's data and is the one the
 * request resolver reads; another purpose (for example `matrix`) is a further database of the same
 * channel. A format, not a closed list (as `environment`).
 */
export const MAIN_SOURCE_PURPOSE = 'main';

/** A purpose name: lowercase, starts with a letter, at most 32 characters. */
export const SOURCE_PURPOSE_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

/** An environment name: lowercase, starts with a letter, at most 32 characters. */
export const SOURCE_ENVIRONMENT_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

/**
 * Where a channel's data lives (#2781): one row per channel, source type, purpose and environment.
 * `secret_ref` says where the connection secret is kept (a scheme and a name); the secret
 * itself is never stored here, and a CHECK refuses anything that looks like a connection URL.
 * RLS is on with no policies: never member-facing.
 */
export const channelSources = pgTable(
  'channel_sources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'restrict' }),
    sourceType: text('source_type').$type<ChannelSourceType>().notNull(),
    environment: text('environment')
      .notNull()
      .default(DEFAULT_SOURCE_ENVIRONMENT),
    purpose: text('purpose').notNull().default(MAIN_SOURCE_PURPOSE),
    level: text('level').$type<ChannelSourceLevel>().notNull(),
    provider: text('provider').$type<ChannelSourceProvider>().notNull(),
    region: text('region'),
    status: text('status')
      .$type<ChannelSourceStatus>()
      .notNull()
      .default('provisioning'),
    schemaVersion: text('schema_version'),
    secretRef: text('secret_ref').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('channel_sources_channel_type_purpose_environment_unique').on(
      table.channelId,
      table.sourceType,
      table.purpose,
      table.environment,
    ),
    check(
      'channel_sources_purpose_check',
      sql`${table.purpose} ~ ${sql.raw(`'${SOURCE_PURPOSE_PATTERN.source}'`)}`,
    ),
    check(
      'channel_sources_source_type_check',
      sql`${table.sourceType} IN (${sqlLiteralList(CHANNEL_SOURCE_TYPES)})`,
    ),
    check(
      'channel_sources_environment_check',
      sql`${table.environment} ~ ${sql.raw(
        `'${SOURCE_ENVIRONMENT_PATTERN.source}'`,
      )}`,
    ),
    check(
      'channel_sources_level_check',
      sql`${table.level} IN (${sqlLiteralList(CHANNEL_SOURCE_LEVELS)})`,
    ),
    check(
      'channel_sources_provider_check',
      sql`${table.provider} IN (${sqlLiteralList(CHANNEL_SOURCE_PROVIDERS)})`,
    ),
    check(
      'channel_sources_status_check',
      sql`${table.status} IN (${sqlLiteralList(CHANNEL_SOURCE_STATUSES)})`,
    ),
    check(
      'channel_sources_secret_ref_check',
      sql`${table.secretRef} ~ ${sql.raw(
        `'^(${SECRET_REF_SCHEMES.join('|')}):[^[:space:]]+$'`,
      )} AND length(${table.secretRef}) <= 4096 AND position('://' IN ${
        table.secretRef
      }) = 0`,
    ),
  ],
).enableRLS();

export type ChannelSource = InferSelectModel<typeof channelSources>;
export type NewChannelSource = InferInsertModel<typeof channelSources>;
