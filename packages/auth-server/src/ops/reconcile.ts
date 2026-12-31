import { MCP_CHANNEL_RESOURCE_SQL_PATTERN, kindOfResource } from '../config';
import { HYPHA_CHANNEL_ID } from '../client-profiles';
import type { OpsContext, Tx } from './context';
import { MAIN_SOURCE_PURPOSE, REQUEST_READABLE_SOURCE_SQL } from './constants';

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
  | 'profile_on_inactive_channel'
  | 'active_channel_without_resource'
  | 'inactive_channel_resource_enabled'
  | 'profile_without_own_grant'
  | 'active_grant_without_link'
  | 'mcp_link_without_grant'
  | 'grant_for_unknown_client'
  | 'grant_ceiling_wider_than_client'
  | 'space_grant_without_channel_grant'
  | 'space_grant_unknown_space'
  | 'share_channel_not_active'
  | 'inclusion_channel_not_active'
  | 'operations_need_attention';

/** A grant for a client the authorization server has not seen is reported after this many days. */
export const UNKNOWN_CLIENT_GRANT_DAYS = 30;

/** SQL: the legacy Hypha MCP resource (exact `/mcp`, query allowed; the 0112 pattern). */
const LEGACY_MCP_SQL_PATTERN =
  '^[Hh][Tt][Tt][Pp][Ss]?://[^/?#]+/mcp([?][^#]*)?$';

/** SQL: the channel slug an MCP resource identifier column names (legacy `/mcp` is Hypha's), else null. */
const slugOfResourceSql = (column: string) =>
  `case when ${column} ~ '${MCP_CHANNEL_RESOURCE_SQL_PATTERN}' then substring(${column} from '/mcp/([a-z0-9-]+)$')
        when ${column} ~ '${LEGACY_MCP_SQL_PATTERN}' then 'hypha' end`;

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
          note: 'mcp_host client with no link to an MCP resource (the legacy /mcp, /mcp/hypha or a channel resource): it gets no token',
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
                           and s.status = 'active' and s.purpose = '${MAIN_SOURCE_PURPOSE}'
                           and ${REQUEST_READABLE_SOURCE_SQL}) order by 1`,
  ))
    add({
      code: 'active_channel_without_active_source',
      severity: 'drift',
      subject: r.slug,
      note: 'active channel with no active main source the request path can read (it cannot serve)',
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

  // Channel MCP resources (#2781 PR 3b): an active channel has an enabled row
  // `<origin>/mcp/<slug>`; a channel that is not active has none enabled.
  const channelRow = (enabled: boolean) =>
    `exists (select 1 from as_oauth_resource r
              where r.identifier ~ '${MCP_CHANNEL_RESOURCE_SQL_PATTERN}'
                and r.identifier like '%/mcp/' || ch.slug
                ${enabled ? 'and coalesce(r.disabled, false) = false' : ''})`;
  for (const r of await q<{ slug: string }>(
    `select ch.slug from channels ch where ch.status = 'active' and not ${channelRow(
      true,
    )}
        -- Hypha's row is declared next to a legacy /mcp: with neither a legacy row nor a
        -- /mcp/hypha row (enabled or not) there is no MCP host to connect to (a local or
        -- API-only setup), so nothing is missing.
        and (ch.slug <> 'hypha'
             or exists (select 1 from as_oauth_resource r
                         where r.identifier ~* '^https?://[^/?#]+/mcp([?][^#]*)?$')
             or ${channelRow(false)})
      order by 1`,
  ))
    add({
      code: 'active_channel_without_resource',
      severity: 'drift',
      subject: r.slug,
      note: 'active channel with no enabled MCP resource row (no AI host can connect to it)',
      hint:
        'expected while it is switched off with "resource disable" ("resource enable" switches it back); otherwise ' +
        (r.slug === 'hypha'
          ? 'the server declares /mcp/hypha next to a configured /mcp: check AUTH_SERVER_RESOURCES and that the server has started since; migration 0115 also creates it'
          : `channel suspend --slug ${r.slug}, then channel reactivate --slug ${r.slug} (creates or enables the row)`),
    });

  for (const r of await q<{ slug: string; status: string }>(
    `select ch.slug, ch.status from channels ch where ch.status <> 'active' and ${channelRow(
      true,
    )} order by 1`,
  ))
    add({
      code: 'inactive_channel_resource_enabled',
      severity: 'drift',
      subject: r.slug,
      note: `${r.status} channel whose MCP resource row is enabled (tokens can still be issued for it)`,
      hint: 'by hand: set disabled = true on its as_oauth_resource row (as channel suspend and revoke do)',
    });

  // Grants (#2781 PR 3b, K145): every client has one on its own channel; an active grant on
  // another channel is linked to that channel's resource row; a link to an MCP resource has a
  // grant behind it.
  for (const r of await q<{ client_id: string; slug: string }>(
    `select p.client_id, ch.slug from client_profiles p
       join channels ch on ch.id = p.channel_id
       join as_oauth_client c on c."clientId" = p.client_id
      where p.status <> 'revoked'
        and not exists (select 1 from channel_client_grants g
                         where g.client_id = p.client_id and g.channel_id = p.channel_id)
      order by 1`,
  ))
    add({
      code: 'profile_without_own_grant',
      severity: 'drift',
      subject: r.client_id,
      note: `no grant on its own channel "${r.slug}" (it gets no token)`,
      hint: `grant create --channel ${r.slug} --client-id ${r.client_id} (or run the data statements of migration 0115 again)`,
    });

  for (const r of await q<{ client_id: string; slug: string }>(
    `select g.client_id, ch.slug from channel_client_grants g
       join channels ch on ch.id = g.channel_id
       join as_oauth_client c on c."clientId" = g.client_id
      where g.status = 'active'
        -- A grant on another channel than the client's own: its link is what lets the client in.
        -- On its own channel only an mcp_host needs the channel's MCP resource (an API
        -- integrator may have only the API resource).
        and not exists (select 1 from client_profiles p
                         where p.client_id = g.client_id
                           and (p.status = 'revoked'
                                or (p.channel_id = g.channel_id
                                    and (p.kind <> 'mcp_host'
                                         -- No MCP link at all: mcp_host_without_mcp_link says so.
                                         or not exists (select 1 from as_oauth_client_resource l2
                                                         where l2."clientId" = g.client_id
                                                           and l2."resourceId" ~* '/mcp(/[a-z0-9-]+)?([?][^#]*)?$')))))
        and exists (select 1 from as_oauth_resource r
                     where r.identifier ~ '${MCP_CHANNEL_RESOURCE_SQL_PATTERN}' and r.identifier like '%/mcp/' || ch.slug)
        -- A link to any resource of the channel counts (for Hypha the legacy /mcp too).
        and not exists (select 1 from as_oauth_client_resource l
                         join as_oauth_resource r on r.identifier = l."resourceId"
                        where l."clientId" = g.client_id
                          and ${slugOfResourceSql('r.identifier')} = ch.slug)
      order by 1, 2`,
  ))
    add({
      code: 'active_grant_without_link',
      severity: 'drift',
      subject: r.client_id,
      note: `active grant on channel "${r.slug}" but no link to its MCP resource (the client is refused there)`,
      hint: `grant suspend --channel ${r.slug} --client-id ${r.client_id}, then grant reactivate --channel ${r.slug} --client-id ${r.client_id} (makes the link again)`,
    });

  for (const r of await q<{
    client_id: string;
    resource: string;
    slug: string;
    pending: boolean;
  }>(
    `select l."clientId" as client_id, l."resourceId" as resource, x.slug,
            exists (select 1 from channel_client_grants g join channels ch on ch.id = g.channel_id
                     where g.client_id = l."clientId" and ch.slug = x.slug
                       and g.status = 'pending') as pending
       from as_oauth_client_resource l
       cross join lateral (select ${slugOfResourceSql(
         'l."resourceId"',
       )} as slug) x
      where x.slug is not null
        and not exists (select 1 from client_profiles p
                         where p.client_id = l."clientId" and p.status = 'revoked')
        and not exists (select 1 from channel_client_grants g join channels ch on ch.id = g.channel_id
                         where g.client_id = l."clientId" and ch.slug = x.slug
                           and g.status in ('active', 'suspended'))
      order by 1, 2`,
  ))
    add({
      code: 'mcp_link_without_grant',
      severity: 'drift',
      subject: r.client_id,
      note: `linked to the MCP resource of channel "${
        r.slug
      }" without an active or suspended grant there (${r.resource})${
        r.pending ? '; its grant there is pending' : ''
      }`,
      hint: r.pending
        ? `if the channel should allow it: grant approve --channel ${r.slug} --client-id ${r.client_id}; if not, remove the link by hand (a pending grant has no link)`
        : `if the channel should allow it: grant create --channel ${r.slug} --client-id ${r.client_id}; if not, remove the link by hand`,
    });

  for (const r of await q<{ client_id: string; slug: string }>(
    `select g.client_id, ch.slug from channel_client_grants g join channels ch on ch.id = g.channel_id
      where g.status <> 'revoked' and g.created_at < now() - make_interval(days => $1)
        and not exists (select 1 from as_oauth_client c where c."clientId" = g.client_id)
      order by 1, 2`,
    [UNKNOWN_CLIENT_GRANT_DAYS],
  ))
    add({
      code: 'grant_for_unknown_client',
      severity: 'drift',
      subject: r.client_id,
      note: `grant on channel "${r.slug}" for a client the authorization server has not seen in ${UNKNOWN_CLIENT_GRANT_DAYS} days`,
      hint: `check the client id with the channel; if it is wrong or not wanted: grant revoke --channel ${r.slug} --client-id ${r.client_id}`,
    });

  for (const r of await q<{ client_id: string; slug: string; wider: string[] }>(
    `select g.client_id, ch.slug,
            array(select s from unnest(g.scope_ceiling) s
                   where not (jsonb_typeof(c.scopes) = 'array' and c.scopes ? s)) as wider
       from channel_client_grants g
       join channels ch on ch.id = g.channel_id
       join as_oauth_client c on c."clientId" = g.client_id
      where g.status <> 'revoked' and c.scopes is not null
        and exists (select 1 from unnest(g.scope_ceiling) s
                     where not (jsonb_typeof(c.scopes) = 'array' and c.scopes ? s))
      order by 1, 2`,
  ))
    add({
      code: 'grant_ceiling_wider_than_client',
      severity: 'drift',
      subject: r.client_id,
      note: `grant ceiling on channel "${
        r.slug
      }" holds scopes the client itself does not have (${r.wider.join(', ')})`,
      hint: `grant update-ceiling --channel ${r.slug} --client-id ${r.client_id} --scope ... (within the client's scopes)`,
    });

  for (const r of await q<{ client_id: string; slug: string; n: string }>(
    `select sg."clientId" as client_id, ch.slug, count(*)::text as n
       from as_client_grant sg join channels ch on ch.id = sg.channel_id
      where not exists (select 1 from channel_client_grants g
                         where g.client_id = sg."clientId" and g.channel_id = sg.channel_id
                           and g.status in ('active', 'suspended'))
        -- A revoked client keeps its space choices on purpose (client revoke): not drift.
        and not exists (select 1 from client_profiles p
                         where p.client_id = sg."clientId" and p.status = 'revoked')
      group by 1, 2 order by 1, 2`,
  ))
    add({
      code: 'space_grant_without_channel_grant',
      severity: 'drift',
      subject: r.client_id,
      note: `${r.n} person(s) hold space grants for it on channel "${r.slug}", which does not allow it`,
      hint: `delete those as_client_grant rows by hand (client "${r.client_id}", channel "${r.slug}"; their space rows go with them). If the channel should allow the client instead: grant create --channel ${r.slug} --client-id ${r.client_id} (grant approve if its grant there is pending)`,
    });

  // Space grants have no foreign key to a Space since #2781 PR 4 (another channel's Spaces live in
  // its own database). The Hypha channel's are checked here, in its database: an id that names no
  // Space any more (the Space was deleted after the choice) reads nothing, so it is reported as
  // information. Another channel's ids are checked by the app against that channel's source when
  // they are stored; reading another source is not reconcile's job (it is read-only here).
  for (const r of await q<{ client_id: string; n: string }>(
    `select gs."clientId" as client_id, count(*)::text as n
       from as_client_grant_space gs
      where gs.channel_id = $1
        and not exists (select 1 from spaces s where s.id = gs."spaceId")
      group by 1 order by 1`,
    [HYPHA_CHANNEL_ID],
  ))
    add({
      code: 'space_grant_unknown_space',
      severity: 'info',
      subject: r.client_id,
      note: `${r.n} Hypha space grant row(s) name a Space that does not exist any more (deleted after the choice; reads nothing)`,
      hint: `optional, by hand: delete those as_client_grant_space rows (client "${r.client_id}", Hypha channel); the person's next "Change spaces" also drops them`,
    });

  // Shares and inclusions (#2785): an active row is of use only while both channels are active. A
  // channel that may come back is information; with a revoked one (final) it is drift:
  // `channel revoke` ends every row that names the channel.
  for (const side of [
    {
      code: 'share_channel_not_active',
      table: 'channel_shares',
      other: 'shared_with_channel_id',
      says: 'shares with',
      command: (a: string, b: string) => `share end --channel ${a} --with ${b}`,
    },
    {
      code: 'inclusion_channel_not_active',
      table: 'channel_inclusions',
      other: 'included_channel_id',
      says: 'includes',
      command: (a: string, b: string) =>
        `include remove --channel ${a} --from ${b}`,
    },
  ] as const)
    for (const r of await q<{
      slug: string;
      status: string;
      other_slug: string;
      other_status: string;
    }>(
      `select a.slug, a.status, b.slug as other_slug, b.status as other_status
         from ${side.table} x
         join channels a on a.id = x.channel_id
         join channels b on b.id = x.${side.other}
        where x.status = 'active' and (a.status <> 'active' or b.status <> 'active')
        order by 1, 3`,
    )) {
      const revoked = [r.status, r.other_status].includes('revoked');
      const command = side.command(r.slug, r.other_slug);
      add({
        code: side.code,
        severity: revoked ? 'drift' : 'info',
        subject: r.slug,
        note: `channel "${r.slug}" (${r.status}) ${side.says} "${r.other_slug}" (${r.other_status}): no effect while either is not active`,
        hint: revoked
          ? command
          : `nothing to do if the channel will be active again; otherwise: ${command}`,
      });
    }

  // App operations of Hypha's channel (#3010), whose data is in this database: how many `operation
  // list` would show. Information: a sent one nobody checked blocks nothing.
  const [stuck] = await q<{ n: number }>(
    `select ((select count(*) from app_operations
               where status = 'submitted' and approved_at <= now() - interval '24 hours')
           + (select count(*) from space_slugs s
               left join app_operations o on o.id = s.operation_id
              where s.channel_id = $1 and s.state = 'owned' and s.operation_id is not null
                and (o.id is null or o.status = 'failed')
                and not exists (select 1 from spaces p where p.slug = s.slug)))::int as n`,
    [HYPHA_CHANNEL_ID],
  );
  if (stuck && stuck.n > 0)
    add({
      code: 'operations_need_attention',
      severity: 'info',
      subject: 'hypha',
      note: `${stuck.n} app operation(s) did not finish by themselves`,
      hint: 'operation list --channel hypha',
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
  // One read-only transaction: the database refuses any write in it, whatever role runs it
  // (a read-only role for reconcile is the operator's second guard, see the README).
  const client = await ctx.pool.connect();
  let findings: Finding[];
  try {
    await client.query('begin transaction read only');
    findings = await scan(client);
  } finally {
    await client.query('rollback').catch(() => undefined);
    client.release();
  }
  return {
    findings,
    drift: findings.filter((f) => f.severity === 'drift').length,
  };
}
