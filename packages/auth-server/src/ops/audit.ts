import type { Tx } from './context';
import { OpsError } from './context';
import type { AuthDbPool } from '../db';

/** The closed list of the `control_plane_audit_action_check` constraint (migration 0141). */
export type AuditAction =
  | 'channel.create'
  | 'channel.rename'
  | 'channel.activate'
  | 'channel.suspend'
  | 'channel.reactivate'
  | 'channel.revoke'
  // The channel's MCP resource row: created, disabled or enabled with the channel's status.
  | 'channel.resource'
  | 'channel.option'
  | 'client.create'
  | 'client.rotate'
  | 'client.suspend'
  | 'client.reactivate'
  | 'client.revoke'
  | 'client.classify'
  | 'client.scopes'
  | 'client.origins'
  | 'resource.disable'
  | 'resource.enable'
  | 'grant.create'
  | 'grant.approve'
  | 'grant.ceiling'
  | 'grant.suspend'
  | 'grant.reactivate'
  | 'grant.revoke'
  | 'share.create'
  | 'share.end'
  | 'include.add'
  | 'include.remove'
  | 'source.add'
  | 'source.check'
  | 'secret.read'
  // App operations of a channel (#3010): ended or freed, and old ones deleted.
  | 'operation.settle'
  | 'operation.purge'
  // In the schema's list since 0108; nothing writes it (reconcile is read-only).
  | 'reconcile.fix';

export type AuditEntry = {
  action: AuditAction;
  channelId?: string | null;
  clientId?: string | null;
  sourceId?: string | null;
  detail?: Record<string, unknown>;
};

/**
 * Key names that must never appear in an audit detail. A programming guard: the commands pass
 * facts (slugs, kinds, counts, key ids), never values; a mistake fails loudly instead of leaving a
 * secret in an append-only table.
 */
const FORBIDDEN_DETAIL_KEY =
  /secret|password|passwd|token|credential|private|connection|url|dsn|payload|ciphertext/i;

function assertNoSecretKeys(value: unknown, path = 'detail'): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertNoSecretKeys(item, `${path}[${i}]`));
  } else if (value && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) {
      if (FORBIDDEN_DETAIL_KEY.test(key))
        throw new OpsError('invalid', `audit ${path}.${key} is not allowed`);
      assertNoSecretKeys(inner, `${path}.${key}`);
    }
  }
}

/** Appends one audit row inside the command's transaction. */
export async function writeAudit(
  db: Tx | AuthDbPool,
  actor: string,
  entry: AuditEntry,
): Promise<void> {
  const detail = entry.detail ?? {};
  assertNoSecretKeys(detail);
  await db.query(
    `insert into control_plane_audit (actor, action, channel_id, client_id, source_id, detail)
     values ($1, $2, $3, $4, $5, $6::jsonb)`,
    [
      actor,
      entry.action,
      entry.channelId ?? null,
      entry.clientId ?? null,
      entry.sourceId ?? null,
      JSON.stringify(detail),
    ],
  );
}
