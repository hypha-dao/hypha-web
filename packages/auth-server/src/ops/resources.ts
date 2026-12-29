import {
  allowedScopesForResource,
  channelResourceIdentifier,
  channelSlugOfResource,
  isHyphaMcpResource,
  kindOfResource,
  mcpOrigin,
} from '../config';
import { writeAudit } from './audit';
import { CHANNEL_RESOURCE_LOCK } from '../channel-grants';
import { OpsError, inTransaction, type OpsContext, type Tx } from './context';

/**
 * A channel's MCP resource rows and the access that hangs on them (#2781 PR 3b, K147 D1, D2).
 *
 * The authorization server accepts a `resource` only if it has a row in `as_oauth_resource`
 * (exact match), and a client only if it is linked to it. The script writes a channel's row
 * `<origin>/mcp/<slug>` when the channel becomes active and disables it while the channel is not
 * (a disabled row stops new tokens and every refresh at once); a grant writes the client's link.
 */

/**
 * The MCP host's origin: from the configured MCP resources (`AUTH_SERVER_RESOURCES`), else from
 * the Hypha channel's MCP resource row when the database has exactly one origin for it.
 */
export async function mcpOriginFor(ctx: OpsContext, tx: Tx): Promise<string> {
  const configured = mcpOrigin(ctx.mcpResources);
  if (configured) return configured;
  const { rows } = await tx.query<{ identifier: string }>(
    `select identifier from as_oauth_resource where identifier ~ '/mcp(/hypha)?([?].*)?$'`,
  );
  const origins = new Set(
    rows
      .map((row) => row.identifier)
      .filter(isHyphaMcpResource)
      .map((identifier) => new URL(identifier).origin),
  );
  if (origins.size === 1) return [...origins][0]!;
  throw new OpsError(
    'invalid',
    'cannot tell the MCP host: set AUTH_SERVER_RESOURCES as the authorization server has it',
  );
}

/** Every resource row that names this channel (for Hypha: `/mcp/hypha` and the legacy `/mcp`). */
export async function channelResourceIdentifiers(
  tx: Tx,
  slug: string,
): Promise<string[]> {
  const { rows } = await tx.query<{ identifier: string }>(
    `select identifier from as_oauth_resource where identifier ~ '/mcp' order by identifier`,
  );
  return rows
    .map((row) => row.identifier)
    .filter((identifier) => channelSlugOfResource(identifier) === slug);
}

/**
 * Every resource a client's grant on a channel covers: the channel's MCP resource rows and, when
 * the channel is the client's own (its profile's), the API resources too (a token for the API
 * resource is on the client's own channel, see `checkTokenGrant`).
 */
export async function grantResourceIdentifiers(
  tx: Tx,
  input: { clientId: string; channelId: string; slug: string },
): Promise<string[]> {
  const identifiers = await channelResourceIdentifiers(tx, input.slug);
  const { rows: own } = await tx.query(
    `select 1 from client_profiles where client_id = $1 and channel_id = $2`,
    [input.clientId, input.channelId],
  );
  if (!own.length) return identifiers;
  const { rows } = await tx.query<{ identifier: string }>(
    `select identifier from as_oauth_resource order by identifier`,
  );
  const api = rows
    .map((row) => row.identifier)
    .filter((identifier) => kindOfResource(identifier) === 'api');
  return [...identifiers, ...api];
}

export type ResourceChange = 'created' | 'enabled' | 'disabled';

/**
 * Creates the channel's resource row, or enables it again. Returns the identifier (the connector
 * URL people add to their AI host) and what changed (null when it was already there and enabled).
 */
export async function ensureChannelResource(
  ctx: OpsContext,
  tx: Tx,
  slug: string,
): Promise<{ identifier: string; change: ResourceChange | null }> {
  const identifier = channelResourceIdentifier(
    await mcpOriginFor(ctx, tx),
    slug,
  );
  // The running server keeps Hypha's MCP rows in line with its own write switch (seed and boot
  // sync), and every channel row has the same list: copy it, so a script run without
  // MCP_WRITES_ENABLED in its environment cannot make a read-only row while the server accepts
  // writes. The script's own switch only applies when the server has written no such row yet.
  // Under the boot sync's lock, held to commit: a sync in progress finishes first, and one that
  // starts later sees this row (see `syncChannelResourceScopes`).
  await tx.query('select pg_advisory_xact_lock($1)', [CHANNEL_RESOURCE_LOCK]);
  const { rows: hypha } = await tx.query<{ allowedScopes: unknown }>(
    `select "allowedScopes" from as_oauth_resource
      where identifier = any($1::text[]) and jsonb_typeof("allowedScopes") = 'array'
      order by identifier desc limit 1`,
    [
      [
        channelResourceIdentifier(new URL(identifier).origin, 'hypha'),
        `${new URL(identifier).origin}/mcp`,
      ],
    ],
  );
  const allowedScopes = hypha[0]
    ? hypha[0].allowedScopes
    : allowedScopesForResource(identifier, {
        mcpWritesEnabled: ctx.mcpWritesEnabled ?? false,
      });
  const { rows } = await tx.query<{ inserted: boolean }>(
    `insert into as_oauth_resource (id, identifier, name, "allowedScopes", disabled, "createdAt", "updatedAt")
     values (gen_random_uuid()::text, $1, $1, $2::jsonb, false, now(), now())
     on conflict (identifier) do update set disabled = false, "updatedAt" = now()
       where as_oauth_resource.disabled is distinct from false
     returning (xmax = 0) as inserted`,
    [identifier, JSON.stringify(allowedScopes)],
  );
  const change = rows[0] ? (rows[0].inserted ? 'created' : 'enabled') : null;
  return { identifier, change };
}

/** Disables every resource row of the channel. Returns the identifiers it changed. */
export async function disableChannelResources(
  tx: Tx,
  slug: string,
): Promise<string[]> {
  const identifiers = await channelResourceIdentifiers(tx, slug);
  if (!identifiers.length) return [];
  const { rows } = await tx.query<{ identifier: string }>(
    `update as_oauth_resource set disabled = true, "updatedAt" = now()
      where identifier = any($1::text[]) and disabled is distinct from true
      returning identifier`,
    [identifiers],
  );
  return rows.map((row) => row.identifier);
}

/**
 * Links the client to the channel's resource rows (the library's per-client check), where the
 * client and the rows exist. Returns the identifiers newly linked.
 */
export async function linkClientToChannel(
  tx: Tx,
  clientId: string,
  slug: string,
): Promise<string[]> {
  const identifiers = await channelResourceIdentifiers(tx, slug);
  if (!identifiers.length) return [];
  const { rows } = await tx.query<{ resourceId: string }>(
    `insert into as_oauth_client_resource (id, "clientId", "resourceId", "createdAt")
     select gen_random_uuid()::text, c."clientId", r, now()
       from as_oauth_client c cross join unnest($2::text[]) as r
      where c."clientId" = $1
     on conflict ("clientId", "resourceId") do nothing
     returning "resourceId"`,
    [clientId, identifiers],
  );
  return rows.map((row) => row.resourceId);
}

/**
 * Takes a client's access to one channel away, for a grant that is revoked: its links to the
 * resources the grant covers (`grantResourceIdentifiers`: on the client's own channel, the API
 * resources too), its refresh and access tokens for them, those resources in each person's consent
 * (a consent left with no resource is deleted, so the app is asked again), and the people's space
 * grants on that channel. Other channels are untouched.
 */
export async function dropChannelAccess(
  tx: Tx,
  input: { clientId: string; channelId: string; slug: string },
): Promise<{ links: number; refreshRows: number; consents: number }> {
  const identifiers = await grantResourceIdentifiers(tx, input);
  let links = 0;
  let refreshRows = 0;
  let consents = 0;
  if (identifiers.length) {
    links =
      (
        await tx.query(
          `delete from as_oauth_client_resource where "clientId" = $1 and "resourceId" = any($2::text[])`,
          [input.clientId, identifiers],
        )
      ).rowCount ?? 0;
    await tx.query(
      `delete from as_oauth_access_token
        where "clientId" = $1 and jsonb_typeof(resources) = 'array' and resources ?| $2::text[]`,
      [input.clientId, identifiers],
    );
    refreshRows =
      (
        await tx.query(
          `delete from as_oauth_refresh_token
            where "clientId" = $1 and jsonb_typeof(resources) = 'array' and resources ?| $2::text[]`,
          [input.clientId, identifiers],
        )
      ).rowCount ?? 0;
    const { rows } = await tx.query<{ id: string; left: number }>(
      `update as_oauth_consent c
          set resources = (select coalesce(jsonb_agg(e), '[]'::jsonb)
                             from jsonb_array_elements(c.resources) e
                            where not ((e #>> '{}') = any($2::text[])))
        where c."clientId" = $1 and jsonb_typeof(c.resources) = 'array' and c.resources ?| $2::text[]
        returning c.id, jsonb_array_length(c.resources) as left`,
      [input.clientId, identifiers],
    );
    consents = rows.length;
    const emptied = rows.filter((row) => row.left === 0).map((row) => row.id);
    if (emptied.length)
      await tx.query(
        `delete from as_oauth_consent where id = any($1::text[])`,
        [emptied],
      );
  }
  await tx.query(
    `delete from as_client_grant where "clientId" = $1 and channel_id = $2`,
    [input.clientId, input.channelId],
  );
  return { links, refreshRows, consents };
}

/**
 * Switches one resource off or on (`as_oauth_resource.disabled`), for any identifier: the API,
 * a channel's MCP resource or the legacy `/mcp`. A disabled resource gets no new token and no
 * refresh, and the request that would use a token is refused. Nothing is deleted.
 */
export async function setResourceDisabled(
  ctx: OpsContext,
  input: {
    identifier: string;
    disabled: boolean;
    /** Needed to switch off `/mcp` or `/mcp/hypha`. */
    allowHyphaMcp?: boolean;
  },
): Promise<{ identifier: string; disabled: boolean; changed: boolean }> {
  const { identifier, disabled } = input;
  if (disabled && isHyphaMcpResource(identifier) && !input.allowHyphaMcp)
    throw new OpsError(
      'state',
      "this is Hypha's own MCP resource. Switching it off stops everyone's AI apps on it, and may stop new apps from registering on any Hypha URL. Add --allow-hypha-mcp if that is meant",
    );
  return inTransaction(ctx, async (tx) => {
    const slug = channelSlugOfResource(identifier);
    // The channel first, as the channel commands lock it, so the two never cross.
    const { rows: channels } = await tx.query<{ id: string; status: string }>(
      `select id, status from channels where slug = $1 for update`,
      [slug],
    );
    const channel = channels[0];
    const { rows } = await tx.query<{ disabled: boolean | null }>(
      `select disabled from as_oauth_resource where identifier = $1 for update`,
      [identifier],
    );
    // Not echoed: a mistyped argument can be a pasted secret.
    if (!rows[0])
      throw new OpsError(
        'not_found',
        'no resource with that identifier (it must match exactly)',
      );
    if ((rows[0].disabled === true) === disabled)
      return { identifier, disabled, changed: false };
    if (!disabled && channel && channel.status !== 'active')
      throw new OpsError(
        'state',
        `channel "${slug}" is ${channel.status}: its MCP resource follows the channel ("channel activate" or "reactivate")`,
      );
    await tx.query(
      `update as_oauth_resource set disabled = $2, "updatedAt" = now() where identifier = $1`,
      [identifier, disabled],
    );
    await writeAudit(tx, ctx.actor, {
      action: disabled ? 'resource.disable' : 'resource.enable',
      channelId: channel?.id ?? null,
      detail: { identifier },
    });
    return { identifier, disabled, changed: true };
  });
}
