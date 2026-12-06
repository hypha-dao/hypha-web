import { kindOfResource } from '../config';
import type { OpsContext, Tx } from './context';
import { REQUEST_READABLE_SOURCE_SQL } from './constants';

/**
 * SQL test on a client id column: the ops script created it. Every `client create` writes a
 * `client.create` audit row (the audit table is append-only); clients the authorization server
 * registered itself (metadata document, dynamic registration) have none. Used for the hints only.
 */
const opsCreated = (column: string) =>
  `exists (select 1 from control_plane_audit a where a.action = 'client.create' and a.client_id = ${column})`;

/**
 * Compares the platform's records with the authorization server's rows (they have no foreign key
 * on purpose: the AS owns its tables, R8) and with the channel rules. Read-only.
 *
 * `drift` is something that should not be (the exit code of `reconcile` is non-zero when there is
 * any); `info` is reported because it is worth knowing but is normal (a client on a channel that
 * is not active yet).
 */
export type FindingCode =
  | 'client_without_profile'
  | 'profile_without_client'
  | 'inactive_profile_client_enabled'
  | 'active_profile_client_disabled'
  | 'client_without_links'
  | 'mcp_host_without_mcp_link'
  | 'revoked_channel_client_not_revoked'
  | 'active_channel_without_active_source'
  | 'revoked_channel_source_not_suspended'
  | 'profile_on_inactive_channel';

export type Finding = {
  code: FindingCode;
  severity: 'drift' | 'info';
  /** A client id, or a channel slug. */
  subject: string;
  note: string;
  /** What to do about it: the script command where one exists, otherwise what to look at. */
  hint: string;
};

export type ReconcileResult = {
  findings: Finding[];
  drift: number;
};

type Db = Pick<Tx, 'query'>;

async function scan(db: Db): Promise<Finding[]> {
  const findings: Finding[] = [];
  const add = (f: Finding) => findings.push(f);

  const q = async <T extends object>(sql: string, values: unknown[] = []) =>
    (await db.query<T>(sql, values)).rows;

  for (const r of await q<{ client_id: string; ops_created: boolean }>(
    `select c."clientId" as client_id, ${opsCreated(
      'c."clientId"',
    )} as ops_created
       from as_oauth_client c
      where not exists (select 1 from client_profiles p where p.client_id = c."clientId") order by 1`,
  ))
    add({
      code: 'client_without_profile',
      severity: 'drift',
      subject: r.client_id,
      note: 'authorization-server client with no profile (no channel)',
      hint: r.ops_created
        ? 'made by the script: its client.create audit row names its channel; restore the profile by hand, or disable the client'
        : 'registered by the authorization server itself, so it belongs to Hypha as an mcp_host: restore that profile by hand, or disable the client',
    });

  for (const r of await q<{ client_id: string; status: string }>(
    `select p.client_id, p.status from client_profiles p
      where not exists (select 1 from as_oauth_client c where c."clientId" = p.client_id) order by 1`,
  ))
    add({
      code: 'profile_without_client',
      severity: 'drift',
      subject: r.client_id,
      note: `${r.status} profile with no authorization-server client`,
      hint: 'the client was deleted from the authorization server: find out why; the profile can then be removed by hand',
    });

  for (const r of await q<{ client_id: string; status: string }>(
    `select p.client_id, p.status from client_profiles p
       join as_oauth_client c on c."clientId" = p.client_id
      where p.status in ('suspended', 'revoked') and coalesce(c.disabled, false) = false order by 1`,
  ))
    add({
      code: 'inactive_profile_client_enabled',
      severity: 'drift',
      subject: r.client_id,
      note: `profile is ${r.status} but the authorization-server client is enabled`,
      hint:
        r.status === 'suspended'
          ? `client reactivate --client-id ${r.client_id}, then client suspend --client-id ${r.client_id}`
          : 'by hand, as client revoke does: disable the client and delete its tokens',
    });

  for (const r of await q<{ client_id: string; status: string }>(
    `select p.client_id, p.status from client_profiles p
       join as_oauth_client c on c."clientId" = p.client_id
      where p.status in ('active', 'pending') and c.disabled = true order by 1`,
  ))
    add({
      code: 'active_profile_client_disabled',
      severity: 'drift',
      subject: r.client_id,
      note: `profile is ${r.status} but the authorization-server client is disabled (disabled by hand?)`,
      hint: `if it should be off: client suspend --client-id ${r.client_id}; if it was disabled by mistake, enable it by hand`,
    });

  const links = await q<{
    client_id: string;
    kind: string;
    resources: string[] | null;
  }>(
    `select p.client_id, p.kind,
            (select array_agg(l."resourceId") from as_oauth_client_resource l where l."clientId" = p.client_id) as resources
       from client_profiles p
       join as_oauth_client c on c."clientId" = p.client_id
      where p.status <> 'revoked' order by 1`,
  );
  for (const r of links) {
    const resources = r.resources ?? [];
    if (r.kind === 'mcp_host') {
      if (!resources.some((id) => kindOfResource(id) === 'mcp'))
        add({
          code: 'mcp_host_without_mcp_link',
          severity: 'drift',
          subject: r.client_id,
          note: 'mcp_host client with no link to the MCP resource (it gets no token)',
          hint: 'check which resources it should have (its client.create audit row, or the defaults for a self-registered client) and add the link by hand',
        });
    } else if (resources.length === 0) {
      add({
        code: 'client_without_links',
        severity: 'drift',
        subject: r.client_id,
        note: 'client with no resource link (it gets no token)',
        hint: 'check which resources it should have (its client.create audit row) and add the link by hand',
      });
    }
  }

  for (const r of await q<{ client_id: string; slug: string; status: string }>(
    `select p.client_id, ch.slug, p.status from client_profiles p join channels ch on ch.id = p.channel_id
      where ch.status = 'revoked'
        and (p.status <> 'revoked'
             or exists (select 1 from as_oauth_client c where c."clientId" = p.client_id and coalesce(c.disabled, false) = false))
      order by 1`,
  ))
    add({
      code: 'revoked_channel_client_not_revoked',
      severity: 'drift',
      subject: r.client_id,
      note: `channel "${r.slug}" is revoked but the client is not`,
      hint:
        r.status === 'revoked'
          ? 'by hand, as client revoke does: disable the client and delete its tokens'
          : `client revoke --client-id ${r.client_id}`,
    });

  for (const r of await q<{ slug: string }>(
    `select ch.slug from channels ch
      where ch.status = 'active'
        and not exists (select 1 from channel_sources s
                         where s.channel_id = ch.id and s.source_type = 'postgres'
                           and s.status = 'active'
                           and ${REQUEST_READABLE_SOURCE_SQL}) order by 1`,
  ))
    add({
      code: 'active_channel_without_active_source',
      severity: 'drift',
      subject: r.slug,
      note: 'active channel with no active source the request path can read (it cannot serve)',
      hint: `channel suspend --slug ${r.slug} until it has one (add-source, or put the existing source right by hand)`,
    });

  for (const r of await q<{ slug: string; n: string }>(
    `select ch.slug, count(*)::text as n from channel_sources s join channels ch on ch.id = s.channel_id
      where ch.status = 'revoked' and s.status in ('provisioning', 'active') group by ch.slug order by 1`,
  ))
    add({
      code: 'revoked_channel_source_not_suspended',
      severity: 'drift',
      subject: r.slug,
      note: `revoked channel with ${r.n} source(s) still provisioning or active`,
      hint: 'by hand: set those sources to suspended (as channel revoke does)',
    });

  for (const r of await q<{ client_id: string; slug: string; status: string }>(
    `select p.client_id, ch.slug, ch.status from client_profiles p join channels ch on ch.id = p.channel_id
      where p.status = 'active' and ch.status in ('pending', 'suspended') order by 1`,
  ))
    add({
      code: 'profile_on_inactive_channel',
      severity: 'info',
      subject: r.client_id,
      note: `active client on a ${r.status} channel ("${r.slug}"): refused until the channel is active`,
      hint: `nothing to do until the channel is ready: channel ${
        r.status === 'pending' ? 'activate' : 'reactivate'
      } --slug ${r.slug}`,
    });

  return findings;
}

/**
 * Reports drift. Read-only: it changes nothing. Each finding carries a hint, naming the script
 * command that puts it right where one exists (audited, with the workflow rules), otherwise what a
 * person should look at. These findings come only from hand edits or a bug, since every command
 * changes both sides in one transaction, so each is worth a look rather than an automatic repair.
 */
export async function reconcile(
  ctx: Pick<OpsContext, 'pool'>,
): Promise<ReconcileResult> {
  const findings = await scan(ctx.pool);
  return {
    findings,
    drift: findings.filter((f) => f.severity === 'drift').length,
  };
}
