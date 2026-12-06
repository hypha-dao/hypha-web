import { randomUUID } from 'node:crypto';
import { kindOfResource } from '../config';
import {
  ensureDefaultClientProfile,
  HYPHA_CHANNEL_ID,
} from '../client-profiles';
import { inTransaction, type OpsContext, type Tx } from './context';
import { writeAudit } from './audit';
import { setClientState } from './client-state';
import { REQUEST_READABLE_SOURCE_SQL } from './constants';

/**
 * SQL test on a client id (`$X` is substituted): the ops script created it. Every `client create`
 * writes a `client.create` audit row, and the audit table is append-only. Such a client had an
 * explicit channel and an explicit resource choice, so reconcile never guesses either for it; the
 * defaults below are only what the authorization server writes for clients it registers itself.
 */
const opsCreated = (column: string) =>
  `exists (select 1 from control_plane_audit a where a.action = 'client.create' and a.client_id = ${column})`;

async function isOpsCreated(tx: Tx, clientId: string): Promise<boolean> {
  const { rows } = await tx.query<{ ops: boolean }>(
    `select ${opsCreated('$1')} as ops`,
    [clientId],
  );
  return rows[0]!.ops;
}

/**
 * Compares the platform's records with the authorization server's rows (they have no foreign key
 * on purpose: the AS owns its tables, R8) and with the channel rules. Read-only unless `fix`.
 *
 * `drift` is something that should not be (the exit code of `reconcile` is non-zero when there is
 * any); `info` is reported because it is worth knowing but is normal (a client on a channel that
 * is not active yet). `--fix` applies only changes that make the system stricter or restore the
 * default the authorization server would have written; everything else is left to a person.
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
  /** What `--fix` does for it, or null when a person has to decide. */
  fix: string | null;
};

export type ReconcileResult = {
  findings: Finding[];
  fixed: { code: FindingCode; subject: string }[];
  drift: number;
  /** True when `--fix` committed repairs but the scan after them failed: `findings` is then the first scan minus the repairs. */
  rescanFailed?: boolean;
};

type Db = Pick<Tx, 'query'>;

async function scan(
  db: Db,
  ctx: Pick<OpsContext, 'mcpResources'>,
): Promise<Finding[]> {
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
      note: r.ops_created
        ? 'client made by the ops script with no profile: its channel is not guessed, restore it by hand'
        : 'authorization-server client with no profile (no channel)',
      fix: r.ops_created
        ? null
        : 'write the default mcp_host profile on the Hypha channel',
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
      fix: null,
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
      fix: `set the profile's state again (client disabled${
        r.status === 'revoked' ? ', tokens deleted' : ''
      })`,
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
      fix: null,
    });

  const links = await q<{
    client_id: string;
    kind: string;
    channel_id: string;
    resources: string[] | null;
    ops_created: boolean;
  }>(
    `select p.client_id, p.kind, p.channel_id, ${opsCreated(
      'p.client_id',
    )} as ops_created,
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
          // Only what applyFix will do: a Hypha client the AS registered itself, with no link at all.
          fix:
            ctx.mcpResources.length &&
            r.channel_id === HYPHA_CHANNEL_ID &&
            !r.ops_created &&
            resources.length === 0
              ? 'link the configured MCP resource'
              : null,
        });
    } else if (resources.length === 0) {
      add({
        code: 'client_without_links',
        severity: 'drift',
        subject: r.client_id,
        note: 'client with no resource link (it gets no token)',
        fix: null,
      });
    }
  }

  for (const r of await q<{ client_id: string; slug: string }>(
    `select p.client_id, ch.slug from client_profiles p join channels ch on ch.id = p.channel_id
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
      fix: 'revoke the client (as client revoke)',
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
      fix: null,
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
      fix: 'suspend its sources',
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
      fix: null,
    });

  return findings;
}

async function applyFix(
  tx: Tx,
  ctx: OpsContext,
  finding: Finding,
): Promise<boolean> {
  switch (finding.code) {
    case 'client_without_profile': {
      const { rows } = await tx.query<{ name: string | null }>(
        `select name from as_oauth_client where "clientId" = $1 for update`,
        [finding.subject],
      );
      // The client may have been deleted since the scan (a DCR purge): then there is nothing to repair.
      if (!rows[0]) return false;
      // An ops-made client had an explicit channel: never put it on Hypha by default.
      if (await isOpsCreated(tx, finding.subject)) return false;
      const created = await ensureDefaultClientProfile(tx, {
        clientId: finding.subject,
        name: rows[0].name,
      });
      // A client disabled by hand gets a suspended profile, so the repair adds no new drift.
      if (created) {
        const { rowCount } = await tx.query(
          `select 1 from as_oauth_client where "clientId" = $1 and disabled = true`,
          [finding.subject],
        );
        if (rowCount) await setClientState(tx, finding.subject, 'suspended');
      }
      return created;
    }
    case 'inactive_profile_client_enabled': {
      const { rows } = await tx.query<{ status: 'suspended' | 'revoked' }>(
        `select status from client_profiles
          where client_id = $1 and status in ('suspended', 'revoked') for update`,
        [finding.subject],
      );
      // Re-checked under the lock: a reactivation since the scan means there is nothing to repair.
      if (!rows[0]) return false;
      await setClientState(tx, finding.subject, rows[0].status);
      return true;
    }
    case 'revoked_channel_client_not_revoked': {
      // Already handled by another finding of the same run (a client can match two).
      const { rows } = await tx.query<{ status: string }>(
        `select status from client_profiles where client_id = $1`,
        [finding.subject],
      );
      const { rowCount } = await tx.query(
        `select 1 from as_oauth_client where "clientId" = $1 and disabled = false`,
        [finding.subject],
      );
      if (rows[0]?.status === 'revoked' && !rowCount) return false;
      await setClientState(tx, finding.subject, 'revoked');
      return true;
    }
    case 'mcp_host_without_mcp_link': {
      if (!ctx.mcpResources.length) return false;
      // Only a Hypha client with no resource at all (what the hook would have written). A client
      // someone made with other resources, or for another channel, is never given more access.
      // The profile is locked and re-read: a `client classify` since the scan must prevent the link.
      const { rowCount: stillMcpHost } = await tx.query(
        `select 1 from client_profiles
          where client_id = $1 and channel_id = $2 and kind = 'mcp_host' for update`,
        [finding.subject, HYPHA_CHANNEL_ID],
      );
      if (!stillMcpHost) return false;
      // An ops-made client chose its resources: zero links is not "the default was lost".
      if (await isOpsCreated(tx, finding.subject)) return false;
      const { rowCount } = await tx.query(
        `insert into as_oauth_client_resource (id, "clientId", "resourceId", "createdAt")
         select gen_random_uuid()::text, $1, r.identifier, now()
           from as_oauth_resource r
          where r.identifier = any($2::text[])
            and not exists (select 1 from as_oauth_client_resource l where l."clientId" = $1)
         on conflict ("clientId", "resourceId") do nothing`,
        [finding.subject, [...ctx.mcpResources]],
      );
      return (rowCount ?? 0) > 0;
    }
    case 'revoked_channel_source_not_suspended': {
      const { rowCount } = await tx.query(
        `update channel_sources s set status = 'suspended', updated_at = now()
           from channels ch where ch.id = s.channel_id and ch.slug = $1
            and ch.status = 'revoked' and s.status in ('provisioning', 'active')`,
        [finding.subject],
      );
      return (rowCount ?? 0) > 0;
    }
    default:
      return false;
  }
}

/**
 * Reports drift; with `fix`, repairs what is safe to repair in one transaction (one audit row
 * per repair) and reports what is left.
 */
export async function reconcile(
  ctx: OpsContext,
  options: { fix?: boolean } = {},
): Promise<ReconcileResult> {
  const before = await scan(ctx.pool, ctx);
  const fixed: ReconcileResult['fixed'] = [];
  let findings = before;
  let rescanFailed = false;
  if (options.fix && before.some((f) => f.fix && f.severity === 'drift')) {
    const run = randomUUID();
    await inTransaction(ctx, async (tx) => {
      for (const finding of before) {
        if (!finding.fix || finding.severity !== 'drift') continue;
        if (!(await applyFix(tx, ctx, finding))) continue;
        fixed.push({ code: finding.code, subject: finding.subject });
        const isChannel =
          finding.code === 'revoked_channel_source_not_suspended';
        const channelId = isChannel
          ? (
              await tx.query<{ id: string }>(
                `select id from channels where slug = $1`,
                [finding.subject],
              )
            ).rows[0]?.id ?? null
          : null;
        await writeAudit(tx, ctx.actor, {
          action: 'reconcile.fix',
          channelId,
          clientId: isChannel ? null : finding.subject,
          detail: {
            code: finding.code,
            subject: finding.subject,
            run,
          },
        });
      }
    });
    // The repairs are committed: a failing rescan must not hide them.
    try {
      findings = await scan(ctx.pool, ctx);
    } catch {
      rescanFailed = true;
      findings = before.filter(
        (f) => !fixed.some((x) => x.code === f.code && x.subject === f.subject),
      );
    }
  }
  return {
    findings,
    fixed,
    drift: findings.filter((f) => f.severity === 'drift').length,
    ...(rescanFailed ? { rescanFailed } : {}),
  };
}
