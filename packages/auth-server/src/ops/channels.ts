import { HYPHA_CHANNEL_ID } from '../client-profiles';
import {
  CHANNEL_SLUG_PATTERN,
  DEFAULT_SOURCE_ENVIRONMENT,
  DISPLAY_NAME_MAX,
  MAIN_SOURCE_PURPOSE,
  REQUEST_READABLE_SOURCE_SQL,
  RESERVED_CHANNEL_SLUGS,
  type ChannelStatus,
} from './constants';
import {
  OpsError,
  inTransaction,
  isUniqueViolation,
  type OpsContext,
  type Tx,
} from './context';
import { writeAudit } from './audit';
import { setClientState } from './client-state';
import { revokeGrantIn, type GrantRow } from './grants';
import {
  disableChannelResources,
  ensureChannelResource,
  type ResourceChange,
} from './resources';
import { endPairsOf } from './shares';

/**
 * Channel commands (#2781, S12, S15, S17). A channel is the tenant: it owns a source (database),
 * its Spaces and its sharing; clients belong to it through their profile.
 *
 * Workflow rules live here and nowhere else (K120): which status may follow which, that the slug
 * changes only while the channel is `pending`, and that nothing moves a channel back to
 * `pending`. The database holds only data rules (CHECKs, uniqueness).
 *
 *   pending ──activate──▶ active ◀──reactivate── suspended
 *      │                    │ └────suspend────────▲
 *      └────────────┬───────┴────────────┬────────┘
 *                   └──────revoke────────▶ revoked (final)
 */
export type ChannelRow = {
  id: string;
  slug: string;
  display_name: string;
  status: ChannelStatus;
};

export function validateSlug(slug: string): string {
  if (!CHANNEL_SLUG_PATTERN.test(slug))
    throw new OpsError(
      'invalid',
      'slug must be 2-63 characters: lowercase letters, digits and "-", starting with a letter or digit',
    );
  if ((RESERVED_CHANNEL_SLUGS as readonly string[]).includes(slug))
    throw new OpsError('invalid', `slug "${slug}" is reserved`);
  return slug;
}

export function validateDisplayName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length < 1 || Array.from(trimmed).length > DISPLAY_NAME_MAX)
    throw new OpsError(
      'invalid',
      `display name must be 1-${DISPLAY_NAME_MAX} characters`,
    );
  return trimmed;
}

/** Reads a channel and locks it for the rest of the transaction. */
export async function lockChannel(tx: Tx, slug: string): Promise<ChannelRow> {
  const { rows } = await tx.query<ChannelRow>(
    `select id, slug, display_name, status from channels where slug = $1 for update`,
    [slug],
  );
  if (!rows[0]) throw new OpsError('not_found', `no channel "${slug}"`);
  return rows[0];
}

function refuseHypha(channel: ChannelRow, verb: string): void {
  if (channel.id === HYPHA_CHANNEL_ID)
    throw new OpsError(
      'forbidden',
      `the Hypha channel cannot be ${verb} by the script (a code change is needed, on purpose)`,
    );
}

function expectStatus(
  channel: ChannelRow,
  allowed: readonly ChannelStatus[],
  verb: string,
): void {
  if (!allowed.includes(channel.status))
    throw new OpsError(
      'state',
      `cannot ${verb} channel "${channel.slug}": it is ${channel.status}`,
    );
}

/**
 * The channel needs at least one active source before it can serve (S15). Which environment a
 * request reads is the resolver's choice (PR 4); a sandbox-only channel can be active and fails
 * closed for requests that name an environment it has no source for.
 */
async function requireActiveSource(
  tx: Tx,
  channelId: string,
  slug: string,
): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `select s.id from channel_sources s
      where s.channel_id = $1 and s.source_type = 'postgres' and s.status = 'active'
        and s.purpose = '${MAIN_SOURCE_PURPOSE}'
        and ${REQUEST_READABLE_SOURCE_SQL}
      order by (s.environment = $2) desc, s.environment limit 1`,
    [channelId, DEFAULT_SOURCE_ENVIRONMENT],
  );
  if (!rows[0])
    throw new OpsError(
      'state',
      `channel "${slug}" has no active main source the request path can read (app tier): add one with add-source first`,
    );
  return rows[0].id;
}

export type CreateChannelInput = {
  slug: string;
  displayName: string;
  ownerPersonId?: number | null;
};

/** Creates a channel in `pending`. Clients may be created on it; nothing is served until `activate`. */
export async function createChannel(
  ctx: OpsContext,
  input: CreateChannelInput,
): Promise<{ id: string; slug: string; status: 'pending' }> {
  const slug = validateSlug(input.slug);
  const displayName = validateDisplayName(input.displayName);
  return inTransaction(ctx, async (tx) => {
    if (input.ownerPersonId != null)
      await requirePerson(tx, input.ownerPersonId);
    let id: string;
    try {
      const { rows } = await tx.query<{ id: string }>(
        `insert into channels (slug, display_name, owner_person_id, status)
         values ($1, $2, $3, 'pending') returning id`,
        [slug, displayName, input.ownerPersonId ?? null],
      );
      id = rows[0]!.id;
    } catch (error) {
      if (isUniqueViolation(error))
        throw new OpsError('conflict', `channel "${slug}" already exists`);
      throw error;
    }
    await writeAudit(tx, ctx.actor, {
      action: 'channel.create',
      channelId: id,
      detail: { slug, displayName, ownerPersonId: input.ownerPersonId ?? null },
    });
    return { id, slug, status: 'pending' as const };
  });
}

/** The owner must be an existing person (the column is a foreign key; this gives a clear message). */
export async function requirePerson(tx: Tx, personId: number): Promise<void> {
  if (!Number.isInteger(personId) || personId < 1)
    throw new OpsError('invalid', 'owner person id must be a positive integer');
  const { rowCount } = await tx.query(`select 1 from people where id = $1`, [
    personId,
  ]);
  if (!rowCount)
    throw new OpsError('not_found', `no person with id ${personId}`);
}

/** Changes the slug. Only while the channel is `pending`: afterwards the slug is a stable handle. */
export async function renameChannel(
  ctx: OpsContext,
  input: { slug: string; newSlug: string },
): Promise<{ slug: string }> {
  const newSlug = validateSlug(input.newSlug);
  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.slug);
    refuseHypha(channel, 'renamed');
    expectStatus(channel, ['pending'], 'rename');
    try {
      await tx.query(
        `update channels set slug = $2, updated_at = now() where id = $1`,
        [channel.id, newSlug],
      );
    } catch (error) {
      if (isUniqueViolation(error))
        throw new OpsError('conflict', `channel "${newSlug}" already exists`);
      throw error;
    }
    await writeAudit(tx, ctx.actor, {
      action: 'channel.rename',
      channelId: channel.id,
      detail: { from: channel.slug, to: newSlug },
    });
    return { slug: newSlug };
  });
}

/**
 * Whether the channel's signal votes are also recorded on chain (the Signals contract). On for
 * every channel unless it opts out; votes made while it is off are not recorded later. Any status
 * but `revoked`; Hypha's own setting is changeable too.
 */
export async function setChannelOnchainVotes(
  ctx: OpsContext,
  input: { slug: string; enabled: boolean },
): Promise<{ slug: string; publishVotesOnChain: boolean }> {
  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.slug);
    expectStatus(channel, ['pending', 'active', 'suspended'], 'change');
    await tx.query(
      `update channels set publish_votes_onchain = $2, updated_at = now() where id = $1`,
      [channel.id, input.enabled],
    );
    await writeAudit(tx, ctx.actor, {
      action: 'channel.option',
      channelId: channel.id,
      detail: {
        slug: channel.slug,
        option: 'publish_votes_onchain',
        value: input.enabled,
      },
    });
    return { slug: channel.slug, publishVotesOnChain: input.enabled };
  });
}

/** The audit row of a change of the channel's MCP resource row. */
async function auditResource(
  ctx: OpsContext,
  tx: Tx,
  channel: ChannelRow,
  identifier: string,
  change: ResourceChange,
): Promise<void> {
  await writeAudit(tx, ctx.actor, {
    action: 'channel.resource',
    channelId: channel.id,
    detail: { slug: channel.slug, identifier, change },
  });
}

/**
 * The channel's MCP resource row exists and is enabled, and every active grant of the channel is
 * linked to it (a grant made while the channel was pending had no row to link to).
 */
async function openChannelResource(
  ctx: OpsContext,
  tx: Tx,
  channel: ChannelRow,
): Promise<string> {
  const { identifier, change } = await ensureChannelResource(
    ctx,
    tx,
    channel.slug,
  );
  if (change) await auditResource(ctx, tx, channel, identifier, change);
  await tx.query(
    `insert into as_oauth_client_resource (id, "clientId", "resourceId", "createdAt")
     select gen_random_uuid()::text, g.client_id, $2, now()
       from channel_client_grants g join as_oauth_client c on c."clientId" = g.client_id
      where g.channel_id = $1 and g.status = 'active'
     on conflict ("clientId", "resourceId") do nothing`,
    [channel.id, identifier],
  );
  return identifier;
}

type ActivateInput = { slug: string };

/**
 * `pending` → `active`, only with an active source. Creates the channel's MCP resource row
 * `<origin>/mcp/<slug>` and returns it: the connector URL people add to their AI host.
 */
export async function activateChannel(
  ctx: OpsContext,
  input: ActivateInput,
): Promise<{ slug: string; status: 'active'; connectorUrl: string }> {
  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.slug);
    expectStatus(channel, ['pending'], 'activate');
    const sourceId = await requireActiveSource(tx, channel.id, channel.slug);
    await tx.query(
      `update channels set status = 'active', updated_at = now() where id = $1`,
      [channel.id],
    );
    await writeAudit(tx, ctx.actor, {
      action: 'channel.activate',
      channelId: channel.id,
      sourceId,
      detail: { slug: channel.slug },
    });
    const connectorUrl = await openChannelResource(ctx, tx, channel);
    return { slug: channel.slug, status: 'active' as const, connectorUrl };
  });
}

/**
 * `active` → `suspended`. Clients, grants and sources are untouched (S17); the channel's MCP
 * resource row is disabled, which stops new tokens and every refresh for it at once. Not Hypha.
 */
export async function suspendChannel(
  ctx: OpsContext,
  input: { slug: string },
): Promise<{ slug: string; status: 'suspended' }> {
  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.slug);
    refuseHypha(channel, 'suspended');
    expectStatus(channel, ['active'], 'suspend');
    await tx.query(
      `update channels set status = 'suspended', updated_at = now() where id = $1`,
      [channel.id],
    );
    await writeAudit(tx, ctx.actor, {
      action: 'channel.suspend',
      channelId: channel.id,
      detail: { slug: channel.slug },
    });
    for (const identifier of await disableChannelResources(tx, channel.slug))
      await auditResource(ctx, tx, channel, identifier, 'disabled');
    return { slug: channel.slug, status: 'suspended' as const };
  });
}

/** `suspended` → `active`, still needing an active source; its MCP resource row is enabled again. */
export async function reactivateChannel(
  ctx: OpsContext,
  input: ActivateInput,
): Promise<{ slug: string; status: 'active'; connectorUrl: string }> {
  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.slug);
    expectStatus(channel, ['suspended'], 'reactivate');
    const sourceId = await requireActiveSource(tx, channel.id, channel.slug);
    await tx.query(
      `update channels set status = 'active', updated_at = now() where id = $1`,
      [channel.id],
    );
    await writeAudit(tx, ctx.actor, {
      action: 'channel.reactivate',
      channelId: channel.id,
      sourceId,
      detail: { slug: channel.slug },
    });
    const connectorUrl = await openChannelResource(ctx, tx, channel);
    return { slug: channel.slug, status: 'active' as const, connectorUrl };
  });
}

/**
 * Revokes a channel (final), in one transaction: the channel becomes `revoked`; each of its
 * clients is revoked as `client revoke` does (profile `revoked`, AS client disabled, refresh and
 * access tokens deleted); every grant on the channel (other channels' clients included) is revoked
 * as `grant revoke` does; every share and inclusion that names it ends, the other channel's side
 * included; its MCP resource row is disabled; its sources are `suspended`. Data is kept: deleting a database is a separate manual step (S17). Not Hypha.
 */
export async function revokeChannel(
  ctx: OpsContext,
  input: { slug: string },
): Promise<{
  slug: string;
  status: 'revoked';
  clients: string[];
  sources: number;
  /** Shares and inclusions ended, on both sides. */
  pairsEnded: number;
}> {
  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.slug);
    refuseHypha(channel, 'revoked');
    expectStatus(channel, ['pending', 'active', 'suspended'], 'revoke');
    // Every client of the channel, also one whose profile already says revoked: that status is not
    // proof that the authorization-server side (disabled, tokens) was done.
    const { rows: clients } = await tx.query<{
      client_id: string;
      was_revoked: boolean;
      enabled: boolean;
    }>(
      `select p.client_id, p.status = 'revoked' as was_revoked,
              coalesce(c.disabled, false) = false as enabled
         from client_profiles p left join as_oauth_client c on c."clientId" = p.client_id
        where p.channel_id = $1 order by p.client_id for update of p`,
      [channel.id],
    );
    for (const { client_id, was_revoked, enabled } of clients) {
      await setClientState(tx, client_id, 'revoked');
      if (!was_revoked || enabled) {
        await writeAudit(tx, ctx.actor, {
          action: 'client.revoke',
          channelId: channel.id,
          clientId: client_id,
          detail: { via: 'channel.revoke' },
        });
      }
    }
    const { rows: grants } = await tx.query<GrantRow>(
      `select id, channel_id, client_id, scope_ceiling, status from channel_client_grants
        where channel_id = $1 and status <> 'revoked' order by client_id for update`,
      [channel.id],
    );
    for (const grant of grants)
      await revokeGrantIn(ctx, tx, channel, grant, 'channel.revoke');
    const pairsEnded = await endPairsOf(ctx, tx, channel.id);
    for (const identifier of await disableChannelResources(tx, channel.slug))
      await auditResource(ctx, tx, channel, identifier, 'disabled');
    const { rowCount: sources } = await tx.query(
      `update channel_sources set status = 'suspended', updated_at = now()
        where channel_id = $1 and status in ('provisioning', 'active')`,
      [channel.id],
    );
    await tx.query(
      `update channels set status = 'revoked', revoked_at = now(), updated_at = now() where id = $1`,
      [channel.id],
    );
    await writeAudit(tx, ctx.actor, {
      action: 'channel.revoke',
      channelId: channel.id,
      detail: {
        slug: channel.slug,
        clients: clients.length,
        grantsRevoked: grants.length,
        sourcesSuspended: sources ?? 0,
        pairsEnded,
      },
    });
    return {
      slug: channel.slug,
      status: 'revoked' as const,
      clients: clients.map((c) => c.client_id),
      sources: sources ?? 0,
      pairsEnded,
    };
  });
}
