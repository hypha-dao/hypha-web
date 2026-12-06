import { check, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { InferInsertModel, InferSelectModel, sql } from 'drizzle-orm';
import { sqlLiteralList } from './shared';

/** Which key encrypted a secret: the request-path key, or the one only the ops environment holds. */
export const CONTROL_PLANE_SECRET_TIERS = ['app', 'ops'] as const;
export type ControlPlaneSecretTier =
  (typeof CONTROL_PLANE_SECRET_TIERS)[number];

/** A key id: letters, digits, `_` and `-`, at most 32 characters. */
export const SECRET_KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

/** The payload shape `v1.<iv>.<ciphertext>.<tag>` and its size cap, as the migration's CHECK says. */
export const SECRET_PAYLOAD_PATTERN =
  /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
export const SECRET_PAYLOAD_MAX_LENGTH = 20000;

/**
 * Encrypted secrets of the control plane (#2781, S7): ciphertext only. `channel_sources.secret_ref`
 * points here as `enc:<id>`. The payload is `v1.<iv>.<ciphertext>.<tag>` (base64url); the row id and
 * key id are part of the authenticated data, so a payload copied to another row does not decrypt.
 * RLS is on with no policies: never member-facing.
 */
export const controlPlaneSecrets = pgTable(
  'control_plane_secrets',
  {
    id: uuid('id').primaryKey(),
    tier: text('tier').$type<ControlPlaneSecretTier>().notNull(),
    keyId: text('key_id').notNull(),
    payload: text('payload').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'control_plane_secrets_tier_check',
      sql`${table.tier} IN (${sqlLiteralList(CONTROL_PLANE_SECRET_TIERS)})`,
    ),
    check(
      'control_plane_secrets_key_id_check',
      sql`${table.keyId} ~ '${sql.raw(SECRET_KEY_ID_PATTERN.source)}'`,
    ),
    check(
      'control_plane_secrets_payload_check',
      sql`${table.payload} ~ '${sql.raw(
        SECRET_PAYLOAD_PATTERN.source,
      )}' AND length(${table.payload}) <= ${SECRET_PAYLOAD_MAX_LENGTH}`,
    ),
  ],
).enableRLS();

export type ControlPlaneSecret = InferSelectModel<typeof controlPlaneSecrets>;
export type NewControlPlaneSecret = InferInsertModel<
  typeof controlPlaneSecrets
>;
