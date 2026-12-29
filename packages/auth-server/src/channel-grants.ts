import {
  AUTH_SERVER_SCOPES,
  MCP_CHANNEL_RESOURCE_SQL_PATTERN,
  channelSlugOfResource,
  kindOfResource,
  scopesForResourceKind,
} from './config';

/**
 * Channel grants (#2781 PR 3b, K145, K148): which clients a channel allows, with a scope ceiling
 * and a status, one row per (channel, client) in `channel_client_grants`. A client's own channel
 * (its profile's `channel_id`) has a grant like any other channel (D5). The channel of a token is
 * the channel its MCP resource names (`/mcp/<slug>`; the legacy `/mcp` is Hypha's); a token for
 * the API resource only is on the client's own channel.
 *
 * The grant is checked at the consent page (offer), at every token issue (code exchange and
 * refresh, refuse) and, from PR 4, on every request (authority, D6). The library's per-client
 * resource link is kept in step with active grants by the writers (D2).
 *
 * Only the files listed in `channel-grants-guard.test.ts` write `channel_client_grants`.
 */

/** Closed list (migration 0115's CHECK); same words as channels and client profiles. */
export const CHANNEL_GRANT_STATUSES = [
  'pending',
  'active',
  'suspended',
  'revoked',
] as const;
export type ChannelGrantStatus = (typeof CHANNEL_GRANT_STATUSES)[number];

/**
 * Every scope a ceiling may hold: the issued vocabulary. Migration 0115's CHECK holds the same
 * list; a unit test keeps the two in step, so a new scope needs a migration that widens it.
 */
export const GRANT_CEILING_SCOPES: readonly string[] = AUTH_SERVER_SCOPES;

/** The one thing these functions need from a pool or a transaction. */
export type GrantDb = {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
};

/**
 * SQL: the scopes of an `as_oauth_client` row aliased `c`, within the vocabulary and in its order
 * (`$vocab` is the vocabulary). A row without scopes may use every scope the server has (the
 * library's rule), so its ceiling is the whole vocabulary.
 */
export const clientScopesSql = (vocab: string) =>
  `array(select v from unnest(${vocab}::text[]) with ordinality as t(v, i)
          where c.scopes is null or (jsonb_typeof(c.scopes) = 'array' and c.scopes ? v)
          order by i)`;

/**
 * Gives a client the active grant on its own channel (the profile's), unless it has one: the
 * default for clients the library registers itself (metadata document, dynamic registration). The
 * ceiling is the client's scopes. A client whose scopes do not include `spaces:read` gets none
 * (the ceiling must hold it; such a client cannot read anything either way). Never loosens or
 * re-activates an existing grant (a revoked row stays revoked). Returns true when a row was written.
 *
 * Also run on demand when a token or a consent finds no grant row at all for the client's own
 * channel (`healOwnChannelGrant`): a client registered by the previous version, between migration
 * 0115 and the deploy, then gets the grant the migration's backfill would have given it.
 *
 * Locks the client row when it is about to write the grant: a scope change in progress
 * (`updateClientScopes`) is waited for, so the ceiling never holds a scope it is removing.
 */
export async function ensureOwnChannelGrant(
  db: GrantDb,
  clientId: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `insert into channel_client_grants (channel_id, client_id, scope_ceiling, status)
     select p.channel_id, p.client_id, x.ceiling, 'active'
       from client_profiles p
       join as_oauth_client c on c."clientId" = p.client_id
       cross join lateral (select ${clientScopesSql('$2')} as ceiling) x
      where p.client_id = $1 and p.status <> 'revoked' and 'spaces:read' = any(x.ceiling)
        -- No lock when there is a grant already (the insert would do nothing).
        and not exists (select 1 from channel_client_grants g
                         where g.channel_id = p.channel_id and g.client_id = p.client_id)
      for share of c
     on conflict (channel_id, client_id) do nothing`,
    [clientId, GRANT_CEILING_SCOPES],
  );
  return (rowCount ?? 0) > 0;
}

/**
 * Links a client to the MCP resource of every channel that has an active grant for it, where that
 * resource row exists (the library's per-client check, D2). For a client the authorization server
 * had not seen when the grant was made (a metadata-document client a channel approved before its
 * first connection): the grant command could not link it then. Idempotent.
 */
export async function linkClientFromGrants(
  db: GrantDb,
  clientId: string,
  origin: string,
): Promise<number> {
  const { rowCount } = await db.query(
    `insert into as_oauth_client_resource (id, "clientId", "resourceId", "createdAt")
     select gen_random_uuid()::text, g.client_id, r.identifier, now()
       from channel_client_grants g
       join channels ch on ch.id = g.channel_id
       join as_oauth_resource r on r.identifier = $2 || '/mcp/' || ch.slug
       join as_oauth_client c on c."clientId" = g.client_id
      where g.client_id = $1 and g.status = 'active'
      -- Waits for a revoke of the grant in progress, then reads its status again: a revoked
      -- grant never gets its link back.
      for share of g
     on conflict ("clientId", "resourceId") do nothing`,
    [clientId, origin],
  );
  return rowCount ?? 0;
}

export type TokenGrantVerdict =
  | { ok: true; channelId: string }
  | {
      ok: false;
      reason:
        | 'two_mcp_resources'
        | 'mixed_channels'
        | 'no_channel'
        | 'no_active_grant'
        | 'above_ceiling';
    };

type RequestGrantRow = {
  channel_id: string;
  slug: string;
  status: string;
  scope_ceiling: string[];
  own: boolean;
};

export type ChannelOfResources =
  | { ok: true; channelId: string }
  | {
      ok: false;
      reason:
        | 'two_mcp_resources'
        | 'mixed_channels'
        | 'unknown_channel'
        | 'no_own_channel';
    };

/**
 * The channel a set of resources is on, by the rule of `requestGrant` but without a grant row:
 * the channel the MCP resources name (one at most), else the client's own channel; an MCP resource
 * together with another resource only when both are on the client's own channel. #2981: the
 * channel an app's consent and tokens are kept under (the consent reference), so an approval, its
 * tokens and the connected-apps page agree on it. Migration 0122 filled existing rows by this rule.
 */
export async function channelOfResources(
  db: GrantDb,
  clientId: string,
  requested: readonly string[],
): Promise<ChannelOfResources> {
  const resources = [...new Set(requested)];
  const mcp = resources.filter((r) => kindOfResource(r) === 'mcp');
  const slugs = [...new Set(mcp.map((r) => channelSlugOfResource(r)))];
  if (slugs.length > 1) return { ok: false, reason: 'two_mcp_resources' };
  const slug = slugs[0] ?? null;
  const needsOwnChannel = mcp.length < resources.length || !slug;
  const { rows } = await db.query<{
    mcp_channel: string | null;
    own_channel: string | null;
  }>(
    `select (select id::text from channels where slug = $2) as mcp_channel,
            (select channel_id::text from client_profiles where client_id = $1) as own_channel`,
    [clientId, slug],
  );
  const mcpChannel = rows[0]?.mcp_channel ?? null;
  const ownChannel = rows[0]?.own_channel ?? null;
  if (slug && !mcpChannel) return { ok: false, reason: 'unknown_channel' };
  if (!needsOwnChannel) return { ok: true, channelId: mcpChannel! };
  if (!ownChannel) return { ok: false, reason: 'no_own_channel' };
  if (slug && mcpChannel !== ownChannel)
    return { ok: false, reason: 'mixed_channels' };
  return { ok: true, channelId: ownChannel };
}

/**
 * The grant row a set of resources is under, whatever its status: the channel the MCP resources
 * name (the legacy `/mcp` and `/mcp/hypha` both name Hypha), else the client's own channel. MCP
 * resources of two channels are refused (D7); an MCP resource together with a non-MCP resource
 * (the API, on the client's own channel) only when both are on the same channel. The consent page,
 * the approval and the token check all use it, so a page is never offered for a set the token step
 * refuses.
 */
async function requestGrant(
  db: GrantDb,
  clientId: string,
  requested: readonly string[],
): Promise<
  | { ok: true; row: RequestGrantRow | undefined; slug: string | null }
  | {
      ok: false;
      reason: 'two_mcp_resources' | 'mixed_channels' | 'no_active_grant';
    }
> {
  const resources = [...new Set(requested)];
  const mcp = resources.filter((r) => kindOfResource(r) === 'mcp');
  const slugs = [...new Set(mcp.map((r) => channelSlugOfResource(r)))];
  if (slugs.length > 1) return { ok: false, reason: 'two_mcp_resources' };
  const slug = slugs[0] ?? null;
  const needsOwnChannel =
    resources.length === 0 || mcp.length < resources.length;
  const { rows } = await db.query<RequestGrantRow>(
    `select g.channel_id, ch.slug, g.status, g.scope_ceiling,
            exists (select 1 from client_profiles p
                     where p.client_id = g.client_id and p.channel_id = g.channel_id) as own
       from channel_client_grants g
       join channels ch on ch.id = g.channel_id
      where g.client_id = $1
        and (ch.slug = $2
             or ($3 and exists (select 1 from client_profiles p
                                 where p.client_id = g.client_id and p.channel_id = g.channel_id)))`,
    [clientId, slug, needsOwnChannel],
  );
  const bySlug = slug ? rows.find((r) => r.slug === slug) : undefined;
  const own = needsOwnChannel ? rows.find((r) => r.own) : undefined;
  if (slug && needsOwnChannel) {
    // An MCP resource and the API resource together: both must be on the same channel.
    if (!bySlug || !own) return { ok: false, reason: 'no_active_grant' };
    if (bySlug.channel_id !== own.channel_id)
      return { ok: false, reason: 'mixed_channels' };
  }
  return { ok: true, row: bySlug ?? own, slug };
}

/**
 * Whether a token for these resources and scopes may be issued to the client: MCP resources of one
 * channel at most (D7), the channel they name (or the client's own channel for the API resource)
 * has an active grant for the client, and every scope is within the grant's ceiling. Read live (no
 * cache), at the code exchange and at every refresh. It can only refuse: the issued scopes come
 * from the library.
 */
export async function checkTokenGrant(
  db: GrantDb,
  input: {
    clientId: string;
    resources: readonly string[];
    scopes: readonly string[];
  },
): Promise<TokenGrantVerdict> {
  const found = await requestGrant(db, input.clientId, input.resources);
  if (!found.ok) return found;
  const grant = found.row;
  if (!grant)
    return { ok: false, reason: found.slug ? 'no_active_grant' : 'no_channel' };
  if (grant.status !== 'active')
    return { ok: false, reason: 'no_active_grant' };
  const ceiling = new Set(grant.scope_ceiling);
  if (input.scopes.some((scope) => !ceiling.has(scope)))
    return { ok: false, reason: 'above_ceiling' };
  return { ok: true, channelId: grant.channel_id };
}

/**
 * Runs a grant lookup; when it finds nothing for a client with no grant row on its own channel at
 * all, gives the client its default own-channel grant (`ensureOwnChannelGrant`, which never
 * loosens or re-activates a row) and looks again. Returns the first result otherwise.
 */
export async function healOwnChannelGrant<T>(
  db: GrantDb,
  clientId: string,
  lookup: () => Promise<T>,
  missing: (result: T) => boolean,
): Promise<T> {
  const first = await lookup();
  if (!missing(first)) return first;
  await ensureOwnChannelGrant(db, clientId);
  // Look again whatever the insert did: a concurrent request may have written the row first.
  return lookup();
}

/** The grant a consent page or an approval works under: the channel of the requested resources. */
export type ConsentGrant = {
  channelId: string;
  slug: string;
  isHypha: boolean;
  status: string;
  ceiling: string[];
};

/**
 * The grant for an authorization request, by the same rule as the token check (`requestGrant`).
 * Null when the token check would refuse the resource set whatever the grant's status (MCP
 * resources of two channels, an MCP resource with the API resource of another channel) or there is
 * no grant row at all (after giving a client with none on its own channel its default one).
 */
export async function grantForRequest(
  db: GrantDb,
  clientId: string,
  resources: readonly string[],
  hyphaChannelId: string,
): Promise<ConsentGrant | null> {
  const found = await healOwnChannelGrant(
    db,
    clientId,
    () => requestGrant(db, clientId, resources),
    (r) => (r.ok ? !r.row : r.reason === 'no_active_grant'),
  );
  if (!found.ok || !found.row) return null;
  const row = found.row;
  return {
    channelId: row.channel_id,
    slug: row.slug,
    isHypha: row.channel_id === hyphaChannelId,
    status: row.status,
    ceiling: row.scope_ceiling,
  };
}

/**
 * Boot sync (K147 finding): the server's seed rewrites only the resources named in its
 * configuration, so a change of the MCP write switch would not reach a channel's resource row,
 * which only the database holds. Rewrites `allowedScopes` of every row in the channel shape from
 * the MCP kind's list (the same for every channel), idempotent. Returns the number of rows
 * changed.
 *
 * Runs under `CHANNEL_RESOURCE_LOCK`, as does the script when it writes a channel row
 * (`ensureChannelResource`, which copies the scopes of the Hypha row). The update starts after the
 * lock is held, so it sees a row the script committed meanwhile; the script, waiting for a sync in
 * progress, copies the scopes the sync wrote. Either way no channel row keeps the other list.
 */
export async function syncChannelResourceScopes(
  pool: { connect(): Promise<GrantDb & { release(): void }> },
  options: { mcpWritesEnabled: boolean },
): Promise<number> {
  const scopes = scopesForResourceKind('mcp', options);
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock($1)', [
      CHANNEL_RESOURCE_LOCK,
    ]);
    const { rowCount } = await client.query(
      `update as_oauth_resource
          set "allowedScopes" = $1::jsonb, "updatedAt" = now()
        where identifier ~ $2
          and "allowedScopes" is distinct from $1::jsonb`,
      [JSON.stringify(scopes), MCP_CHANNEL_RESOURCE_SQL_PATTERN],
    );
    await client.query('commit');
    return rowCount ?? 0;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Transaction-level advisory lock key shared by the boot sync and the script's channel-row writes
 * (see `syncChannelResourceScopes`). An arbitrary constant, used for nothing else.
 */
export const CHANNEL_RESOURCE_LOCK = 27810147;
