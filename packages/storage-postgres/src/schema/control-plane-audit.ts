import {
  bigserial,
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { InferInsertModel, InferSelectModel, sql } from 'drizzle-orm';
import { sqlLiteralList } from './shared';

/** Closed list; a new action needs a migration that widens the CHECK. */
export const CONTROL_PLANE_AUDIT_ACTIONS = [
  'channel.create',
  'channel.rename',
  'channel.activate',
  'channel.suspend',
  'channel.reactivate',
  'channel.revoke',
  'channel.resource',
  'channel.option',
  'client.create',
  'client.rotate',
  'client.suspend',
  'client.reactivate',
  'client.revoke',
  'client.classify',
  'client.scopes',
  'client.origins',
  'resource.disable',
  'resource.enable',
  'grant.create',
  'grant.approve',
  'grant.ceiling',
  'grant.suspend',
  'grant.reactivate',
  'grant.revoke',
  'share.create',
  'share.end',
  'include.add',
  'include.remove',
  'source.add',
  'source.check',
  'secret.read',
  'operation.settle',
  'operation.purge',
  'reconcile.fix',
] as const;
export type ControlPlaneAuditAction =
  (typeof CONTROL_PLANE_AUDIT_ACTIONS)[number];

/**
 * Append-only trail of control-plane writes and audited secret reads (#2781): one row per
 * change. A trigger refuses UPDATE, DELETE and TRUNCATE. No foreign keys, so the trail outlives
 * any later cleanup of the rows it names. `detail` never holds a secret.
 * RLS is on with no policies: never member-facing.
 */
export const controlPlaneAudit = pgTable(
  'control_plane_audit',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    /** Who acted: a person, an operator or a named part of the platform. */
    actor: text('actor').notNull(),
    action: text('action').$type<ControlPlaneAuditAction>().notNull(),
    channelId: uuid('channel_id'),
    clientId: text('client_id'),
    sourceId: uuid('source_id'),
    detail: jsonb('detail')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
  },
  (table) => [
    index('control_plane_audit_channel_id_idx').on(table.channelId, table.at),
    index('control_plane_audit_client_id_idx').on(table.clientId, table.at),
    check(
      'control_plane_audit_actor_check',
      sql`length(btrim(${table.actor})) BETWEEN 1 AND 255`,
    ),
    check(
      'control_plane_audit_action_check',
      sql`${table.action} IN (${sqlLiteralList(CONTROL_PLANE_AUDIT_ACTIONS)})`,
    ),
  ],
).enableRLS();

export type ControlPlaneAuditEntry = InferSelectModel<typeof controlPlaneAudit>;
export type NewControlPlaneAuditEntry = InferInsertModel<
  typeof controlPlaneAudit
>;
