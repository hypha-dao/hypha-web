import { HYPHA_CHANNEL_ID } from '../client-profiles';
import {
  CHANNEL_SLUG_PATTERN,
  DEFAULT_SOURCE_ENVIRONMENT,
  DISPLAY_NAME_MAX,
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

/** The channel needs an active source in the environment before it can serve (S15). */
async function requireActiveSource(
  tx: Tx,
  channelId: string,
  environment: string,
  slug: string,
): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `select id from channel_sources
      where channel_id = $1 and source_type = 'postgres' and environment = $2 and status = 'active'`,
    [channelId, environment],
  );
  if (!rows[0])
    throw new OpsError(
      'state',
      `channel "${slug}" has no active ${environment} source: add one with add-source first`,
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

type ActivateInput = { slug: string; environment?: string };

/** `pending` → `active`, only with an active source in the environment (default production). */
export async function activateChannel(
  ctx: OpsContext,
  input: ActivateInput,
): Promise<{ slug: string; status: 'active' }> {
  const environment = input.environment ?? DEFAULT_SOURCE_ENVIRONMENT;
  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.slug);
    expectStatus(channel, ['pending'], 'activate');
    const sourceId = await requireActiveSource(
      tx,
      channel.id,
      environment,
      channel.slug,
    );
    await tx.query(
      `update channels set status = 'active', updated_at = now() where id = $1`,
      [channel.id],
    );
    await writeAudit(tx, ctx.actor, {
      action: 'channel.activate',
      channelId: channel.id,
      sourceId,
      detail: { slug: channel.slug, environment },
    });
    return { slug: channel.slug, status: 'active' as const };
  });
}

/** `active` → `suspended`. Status only: clients and sources are untouched (S17). Not Hypha. */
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
    return { slug: channel.slug, status: 'suspended' as const };
  });
}

/** `suspended` → `active`, still needing an active source. */
export async function reactivateChannel(
  ctx: OpsContext,
  input: ActivateInput,
): Promise<{ slug: string; status: 'active' }> {
  const environment = input.environment ?? DEFAULT_SOURCE_ENVIRONMENT;
  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.slug);
    expectStatus(channel, ['suspended'], 'reactivate');
    const sourceId = await requireActiveSource(
      tx,
      channel.id,
      environment,
      channel.slug,
    );
    await tx.query(
      `update channels set status = 'active', updated_at = now() where id = $1`,
      [channel.id],
    );
    await writeAudit(tx, ctx.actor, {
      action: 'channel.reactivate',
      channelId: channel.id,
      sourceId,
      detail: { slug: channel.slug, environment },
    });
    return { slug: channel.slug, status: 'active' as const };
  });
}

/**
 * Revokes a channel (final), in one transaction: the channel becomes `revoked`; each of its
 * clients is revoked as `client revoke` does (profile `revoked`, AS client disabled, refresh and
 * access tokens deleted); its sources are `suspended`. Data is kept: deleting a database is a
 * separate manual step (S17). Not Hypha.
 */
export async function revokeChannel(
  ctx: OpsContext,
  input: { slug: string },
): Promise<{
  slug: string;
  status: 'revoked';
  clients: string[];
  sources: number;
}> {
  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.slug);
    refuseHypha(channel, 'revoked');
    expectStatus(channel, ['pending', 'active', 'suspended'], 'revoke');
    const { rows: clients } = await tx.query<{ client_id: string }>(
      `select client_id from client_profiles
        where channel_id = $1 and status <> 'revoked' order by client_id for update`,
      [channel.id],
    );
    for (const { client_id } of clients) {
      await setClientState(tx, client_id, 'revoked');
      await writeAudit(tx, ctx.actor, {
        action: 'client.revoke',
        channelId: channel.id,
        clientId: client_id,
        detail: { via: 'channel.revoke' },
      });
    }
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
        sourcesSuspended: sources ?? 0,
      },
    });
    return {
      slug: channel.slug,
      status: 'revoked' as const,
      clients: clients.map((c) => c.client_id),
      sources: sources ?? 0,
    };
  });
}
