import {
  GRANT_CEILING_SCOPES,
  clientScopesSql,
  type ChannelGrantStatus,
} from '../channel-grants';
import { RETIRED_SCOPES } from '../config';
import { OpsError, inTransaction, type OpsContext, type Tx } from './context';
import { writeAudit } from './audit';
import { lockChannel, requirePerson, type ChannelRow } from './channels';
import {
  dropChannelAccess,
  grantResourceIdentifiers,
  linkClientToChannel,
} from './resources';

/**
 * Grant commands (#2781 PR 3b, K145, K148): which clients a channel allows, and up to which scopes.
 * Each command is one transaction: the grant row, the library's link to the channel's MCP resource,
 * and an audit row.
 *
 *   pending ──approve──▶ active ◀──reactivate── suspended
 *                          │ └──────suspend──────▲
 *     (any but revoked) ───┴──────revoke──────────▶ revoked (final for that row)
 *
 * - `suspend` is reversible: the link, the tokens and the people's consents are kept; the token
 *   hook refuses the next refresh while the grant is not active.
 * - `revoke` takes the channel away from the client: link, tokens, the channel's resources in the
 *   consents, and the people's space grants on that channel. A later `create` makes a new row.
 * - The ceiling never holds more than the client's own scopes (when the client is known) and always
 *   holds `spaces:read`.
 */
export type GrantRow = {
  id: string;
  channel_id: string;
  client_id: string;
  scope_ceiling: string[];
  status: ChannelGrantStatus;
};

const CLIENT_ID_MAX = 255;
const NOTE_MAX = 500;

function validateClientId(clientId: string): string {
  if (
    !clientId ||
    clientId.length > CLIENT_ID_MAX ||
    clientId.trim() !== clientId
  )
    throw new OpsError(
      'invalid',
      `client id must be 1-${CLIENT_ID_MAX} characters, without surrounding spaces`,
    );
  return clientId;
}

function validateNote(note: string | undefined): string | null {
  if (note === undefined) return null;
  const trimmed = note.trim();
  if (Array.from(trimmed).length > NOTE_MAX)
    throw new OpsError(
      'invalid',
      `note must be at most ${NOTE_MAX} characters`,
    );
  return trimmed || null;
}

/**
 * A ceiling as given: known scopes only, always with `spaces:read` (every other scope acts in the
 * spaces chosen under it), and with `offline_access` (the authorize hook asks for it on every
 * request) unless the client's own scopes leave it out. In the vocabulary's order, so equal
 * ceilings compare equal.
 */
export function validateCeiling(
  scopes: readonly string[],
  own: readonly string[] | null = null,
): string[] {
  for (const scope of scopes)
    if (!GRANT_CEILING_SCOPES.includes(scope))
      throw new OpsError('invalid', `unknown scope "${scope}"`);
  const wanted = new Set([...scopes, 'spaces:read']);
  if (own === null || own.includes('offline_access'))
    wanted.add('offline_access');
  return GRANT_CEILING_SCOPES.filter((scope) => wanted.has(scope));
}

/** The client's own scopes (within the vocabulary), or null when the AS does not know the client. */
async function clientScopes(
  tx: Tx,
  clientId: string,
  /** Holds the row, so that "client update-scopes" cannot change the scopes before commit. */
  hold = false,
): Promise<string[] | null> {
  const { rows } = await tx.query<{ scopes: string[] }>(
    `select ${clientScopesSql(
      '$2',
    )} as scopes from as_oauth_client c where c."clientId" = $1${
      hold ? ' for share of c' : ''
    }`,
    [clientId, GRANT_CEILING_SCOPES],
  );
  return rows[0] ? rows[0].scopes : null;
}

/** No command adds a scope that no route uses to a ceiling. */
function requireNoRetired(scopes: readonly string[]): void {
  for (const scope of scopes)
    if ((RETIRED_SCOPES as readonly string[]).includes(scope))
      throw new OpsError(
        'invalid',
        `scope "${scope}" is no longer offered: no route uses it`,
      );
}

function withinClient(
  ceiling: readonly string[],
  own: readonly string[] | null,
) {
  if (own === null) return;
  const wider = ceiling.filter((scope) => !own.includes(scope));
  if (wider.length)
    throw new OpsError(
      'invalid',
      `the ceiling is wider than the client's own scopes (${wider.join(
        ', ',
      )}): the client could never use them`,
    );
}

async function lockGrant(
  tx: Tx,
  channel: ChannelRow,
  clientId: string,
): Promise<GrantRow> {
  const { rows } = await tx.query<GrantRow>(
    `select id, channel_id, client_id, scope_ceiling, status from channel_client_grants
      where channel_id = $1 and client_id = $2 for update`,
    [channel.id, clientId],
  );
  if (!rows[0])
    throw new OpsError(
      'not_found',
      `channel "${channel.slug}" has no grant for client "${clientId}"`,
    );
  return rows[0];
}

function expectGrantStatus(
  grant: GrantRow,
  allowed: readonly ChannelGrantStatus[],
  verb: string,
  slug: string,
) {
  if (!allowed.includes(grant.status))
    throw new OpsError(
      'state',
      `cannot ${verb} the grant of client "${grant.client_id}" on channel "${slug}": it is ${grant.status}`,
    );
}

export type CreateGrantInput = {
  channelSlug: string;
  clientId: string;
  /** The ceiling; default the client's own scopes (required for a client not known yet). */
  scopes?: readonly string[];
  note?: string;
  /** Create it `pending` (for an approval later) instead of `active`. */
  pending?: boolean;
  approvedByPersonId?: number | null;
  requestedByPersonId?: number | null;
};

export type GrantResult = {
  channel: string;
  clientId: string;
  status: ChannelGrantStatus;
  ceiling: string[];
  /** Resource identifiers the client was newly linked to. */
  linked?: string[];
  /** The link made again after commit failed (the command succeeded; see `linkAfterCommit`). */
  linkRetryFailed?: true;
};

/**
 * After a grant's transaction commits, links the client again. A client the authorization server
 * registered while that transaction ran was not visible to it, and the registration hook could not
 * see the uncommitted grant, so neither made the link; whichever runs last does. Only while the
 * grant is still active, read with a share lock: a revoke in progress finishes first (no link), or
 * waits for this one and then removes the link. Idempotent. Returns false when it failed (the
 * command still succeeded; the next metadata refresh of the client links it too).
 */
export async function linkAfterCommit(
  ctx: OpsContext,
  slug: string,
  clientId: string,
  /** For tests: runs inside the transaction, after the link, before commit. */
  hooks: { beforeCommit?: () => void | Promise<void> } = {},
): Promise<boolean> {
  try {
    await inTransaction(
      { ...ctx, beforeCommit: hooks.beforeCommit },
      async (tx) => {
        const { rows } = await tx.query(
          `select 1 from channel_client_grants g join channels ch on ch.id = g.channel_id
          where ch.slug = $1 and g.client_id = $2 and g.status = 'active'
          for share of g`,
          [slug, clientId],
        );
        if (rows.length) await linkClientToChannel(tx, clientId, slug);
      },
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Allows a client on a channel. The client may not be known to the authorization server yet (a
 * metadata-document client before its first connection): its link is then made when it first
 * connects (`onClientCreated`), and the ceiling must be named. A revoked grant is replaced by a new
 * row. Refused on a revoked channel.
 */
export async function createGrant(
  ctx: OpsContext,
  input: CreateGrantInput,
): Promise<GrantResult> {
  const clientId = validateClientId(input.clientId);
  const note = validateNote(input.note);
  const result = await inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.channelSlug);
    if (channel.status === 'revoked')
      throw new OpsError('state', `channel "${channel.slug}" is revoked`);
    for (const person of [input.approvedByPersonId, input.requestedByPersonId])
      if (person != null) await requirePerson(tx, person);
    requireNoRetired(input.scopes ?? []);
    const own = await clientScopes(tx, clientId, true);
    const named = input.scopes?.length
      ? validateCeiling(input.scopes, own)
      : null;
    if (!named && own === null)
      throw new OpsError(
        'invalid',
        `client "${clientId}" is not known to the authorization server yet: name the ceiling (--scope)`,
      );
    // Default: the client's own scopes, without any that no route uses.
    const ceiling =
      named ??
      own!.filter((s) => !(RETIRED_SCOPES as readonly string[]).includes(s));
    if (!ceiling.includes('spaces:read'))
      throw new OpsError(
        'invalid',
        `client "${clientId}" cannot be granted: its scopes do not include spaces:read`,
      );
    withinClient(ceiling, own);
    const { rows: existing } = await tx.query<{ id: string; status: string }>(
      `select id, status from channel_client_grants where channel_id = $1 and client_id = $2 for update`,
      [channel.id, clientId],
    );
    if (existing[0] && existing[0].status !== 'revoked')
      throw new OpsError(
        'conflict',
        `channel "${channel.slug}" already has a ${existing[0].status} grant for client "${clientId}"`,
      );
    if (existing[0])
      await tx.query(`delete from channel_client_grants where id = $1`, [
        existing[0].id,
      ]);
    const status: ChannelGrantStatus = input.pending ? 'pending' : 'active';
    const { rows } = await tx.query<{ id: string }>(
      `insert into channel_client_grants
         (channel_id, client_id, scope_ceiling, status, requested_by_person_id, approved_by_person_id, note)
       values ($1, $2, $3::text[], $4, $5, $6, $7) returning id`,
      [
        channel.id,
        clientId,
        ceiling,
        status,
        input.requestedByPersonId ?? null,
        status === 'active' ? input.approvedByPersonId ?? null : null,
        note,
      ],
    );
    const linked =
      status === 'active'
        ? await linkClientToChannel(tx, clientId, channel.slug)
        : [];
    await writeAudit(tx, ctx.actor, {
      action: 'grant.create',
      channelId: channel.id,
      clientId,
      detail: {
        channel: channel.slug,
        grantId: rows[0]!.id,
        status,
        ceiling,
        clientKnown: own !== null,
        linked,
        ...(existing[0] ? { replacesRevokedGrant: existing[0].id } : {}),
      },
    });
    return { channel: channel.slug, clientId, status, ceiling, linked };
  });
  if (
    result.status === 'active' &&
    !(await linkAfterCommit(ctx, result.channel, clientId))
  )
    return { ...result, linkRetryFailed: true };
  return result;
}

/** `pending` → `active`, with its link. */
export async function approveGrant(
  ctx: OpsContext,
  input: {
    channelSlug: string;
    clientId: string;
    approvedByPersonId?: number | null;
  },
): Promise<GrantResult> {
  const result = await inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.channelSlug);
    if (channel.status === 'revoked')
      throw new OpsError('state', `channel "${channel.slug}" is revoked`);
    const grant = await lockGrant(tx, channel, input.clientId);
    expectGrantStatus(grant, ['pending'], 'approve', channel.slug);
    if (input.approvedByPersonId != null)
      await requirePerson(tx, input.approvedByPersonId);
    withinClient(grant.scope_ceiling, await clientScopes(tx, grant.client_id));
    await tx.query(
      `update channel_client_grants set status = 'active', approved_by_person_id = $2, updated_at = now() where id = $1`,
      [grant.id, input.approvedByPersonId ?? null],
    );
    const linked = await linkClientToChannel(tx, grant.client_id, channel.slug);
    await writeAudit(tx, ctx.actor, {
      action: 'grant.approve',
      channelId: channel.id,
      clientId: grant.client_id,
      detail: { channel: channel.slug, grantId: grant.id, linked },
    });
    return {
      channel: channel.slug,
      clientId: grant.client_id,
      status: 'active' as const,
      ceiling: grant.scope_ceiling,
      linked,
    };
  });
  if (!(await linkAfterCommit(ctx, result.channel, result.clientId)))
    return { ...result, linkRetryFailed: true as const };
  return result;
}

/**
 * Changes the ceiling of a grant that is not revoked. A narrower ceiling also drops the removed
 * scopes from the people's consents for the channel's resources, so the next connection shows the
 * approval page with what is left (otherwise the library would skip the page and the token hook
 * would refuse the code). Tokens already issued are refused at their next refresh.
 */
export async function updateGrantCeiling(
  ctx: OpsContext,
  input: { channelSlug: string; clientId: string; scopes: readonly string[] },
): Promise<GrantResult> {
  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.channelSlug);
    const grant = await lockGrant(tx, channel, input.clientId);
    expectGrantStatus(
      grant,
      ['pending', 'active', 'suspended'],
      'change',
      channel.slug,
    );
    // A ceiling that already holds a retired scope may be set again with it.
    requireNoRetired(
      input.scopes.filter((s) => !grant.scope_ceiling.includes(s)),
    );
    const own = await clientScopes(tx, grant.client_id);
    const ceiling = validateCeiling(input.scopes, own);
    withinClient(ceiling, own);
    await tx.query(
      `update channel_client_grants set scope_ceiling = $2::text[], updated_at = now() where id = $1`,
      [grant.id, ceiling],
    );
    const dropped = grant.scope_ceiling.filter((s) => !ceiling.includes(s));
    let consentsNarrowed = 0;
    if (dropped.length) {
      // The consents for every resource the grant covers: on the client's own channel the API
      // resources too, or an API consent would keep the dropped scopes and skip the page.
      const identifiers = await grantResourceIdentifiers(tx, {
        clientId: grant.client_id,
        channelId: channel.id,
        slug: channel.slug,
      });
      if (identifiers.length)
        consentsNarrowed =
          (
            await tx.query(
              `update as_oauth_consent c
                  set scopes = (select coalesce(jsonb_agg(e), '[]'::jsonb)
                                  from jsonb_array_elements_text(c.scopes) e
                                 where e = any($3::text[]))
                where c."clientId" = $1 and jsonb_typeof(c.resources) = 'array'
                  and c.resources ?| $2::text[] and jsonb_typeof(c.scopes) = 'array'
                  and c.scopes ?| $4::text[]`,
              [grant.client_id, identifiers, ceiling, dropped],
            )
          ).rowCount ?? 0;
    }
    await writeAudit(tx, ctx.actor, {
      action: 'grant.ceiling',
      channelId: channel.id,
      clientId: grant.client_id,
      detail: {
        channel: channel.slug,
        grantId: grant.id,
        from: grant.scope_ceiling,
        to: ceiling,
        consentsNarrowed,
      },
    });
    return {
      channel: channel.slug,
      clientId: grant.client_id,
      status: grant.status,
      ceiling,
    };
  });
}

/** `active` → `suspended`: reversible, nothing deleted; the next refresh is refused. */
export async function suspendGrant(
  ctx: OpsContext,
  input: { channelSlug: string; clientId: string },
): Promise<GrantResult> {
  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.channelSlug);
    const grant = await lockGrant(tx, channel, input.clientId);
    expectGrantStatus(grant, ['active'], 'suspend', channel.slug);
    await tx.query(
      `update channel_client_grants set status = 'suspended', updated_at = now() where id = $1`,
      [grant.id],
    );
    await writeAudit(tx, ctx.actor, {
      action: 'grant.suspend',
      channelId: channel.id,
      clientId: grant.client_id,
      detail: { channel: channel.slug, grantId: grant.id },
    });
    return {
      channel: channel.slug,
      clientId: grant.client_id,
      status: 'suspended',
      ceiling: grant.scope_ceiling,
    };
  });
}

/** `suspended` → `active`, with its link (made again if it went missing). */
export async function reactivateGrant(
  ctx: OpsContext,
  input: { channelSlug: string; clientId: string },
): Promise<GrantResult> {
  const result = await inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.channelSlug);
    if (channel.status === 'revoked')
      throw new OpsError('state', `channel "${channel.slug}" is revoked`);
    const grant = await lockGrant(tx, channel, input.clientId);
    expectGrantStatus(grant, ['suspended'], 'reactivate', channel.slug);
    withinClient(grant.scope_ceiling, await clientScopes(tx, grant.client_id));
    await tx.query(
      `update channel_client_grants set status = 'active', updated_at = now() where id = $1`,
      [grant.id],
    );
    const linked = await linkClientToChannel(tx, grant.client_id, channel.slug);
    await writeAudit(tx, ctx.actor, {
      action: 'grant.reactivate',
      channelId: channel.id,
      clientId: grant.client_id,
      detail: { channel: channel.slug, grantId: grant.id, linked },
    });
    return {
      channel: channel.slug,
      clientId: grant.client_id,
      status: 'active' as const,
      ceiling: grant.scope_ceiling,
      linked,
    };
  });
  if (!(await linkAfterCommit(ctx, result.channel, result.clientId)))
    return { ...result, linkRetryFailed: true as const };
  return result;
}

/** Revokes a grant in the caller's transaction (also used by a channel's cascade revoke). */
export async function revokeGrantIn(
  ctx: OpsContext,
  tx: Tx,
  channel: ChannelRow,
  grant: GrantRow,
  via?: string,
): Promise<void> {
  await tx.query(
    `update channel_client_grants set status = 'revoked', revoked_at = coalesce(revoked_at, now()), updated_at = now() where id = $1`,
    [grant.id],
  );
  const dropped = await dropChannelAccess(tx, {
    clientId: grant.client_id,
    channelId: channel.id,
    slug: channel.slug,
  });
  await writeAudit(tx, ctx.actor, {
    action: 'grant.revoke',
    channelId: channel.id,
    clientId: grant.client_id,
    detail: {
      channel: channel.slug,
      grantId: grant.id,
      from: grant.status,
      ...dropped,
      ...(via ? { via } : {}),
    },
  });
}

/** Any status but `revoked` → `revoked`: the client loses the channel (see the module comment). */
export async function revokeGrant(
  ctx: OpsContext,
  input: { channelSlug: string; clientId: string },
): Promise<GrantResult> {
  return inTransaction(ctx, async (tx) => {
    const channel = await lockChannel(tx, input.channelSlug);
    const grant = await lockGrant(tx, channel, input.clientId);
    expectGrantStatus(
      grant,
      ['pending', 'active', 'suspended'],
      'revoke',
      channel.slug,
    );
    await revokeGrantIn(ctx, tx, channel, grant);
    return {
      channel: channel.slug,
      clientId: grant.client_id,
      status: 'revoked',
      ceiling: grant.scope_ceiling,
    };
  });
}

/** `client create` refuses a client that could never be granted (see `createGrant`). */
export function requireGrantableScopes(scopes: readonly string[]): void {
  if (!scopes.includes('spaces:read'))
    throw new OpsError(
      'invalid',
      'the scopes must include spaces:read: a client without it cannot be granted on any channel',
    );
}

/**
 * The grant a new client gets on its own channel (`client create`), in the caller's transaction:
 * active, the ceiling being the client's scopes. A grant the channel already made for this client
 * id before it existed (`grant create` for a client not known yet) is kept as it is: its ceiling
 * must be within the new client's scopes, and its status is not changed. A revoked one is
 * replaced, as `grant create` does. Audited as `grant.create` via `client.create`.
 */
export async function createOwnChannelGrantIn(
  ctx: OpsContext,
  tx: Tx,
  channel: ChannelRow,
  clientId: string,
  scopes: readonly string[],
): Promise<void> {
  requireGrantableScopes(scopes);
  const { rows: existing } = await tx.query<GrantRow>(
    `select id, channel_id, client_id, scope_ceiling, status from channel_client_grants
      where channel_id = $1 and client_id = $2 for update`,
    [channel.id, clientId],
  );
  if (existing[0] && existing[0].status !== 'revoked') {
    withinClient(existing[0].scope_ceiling, scopes);
    return;
  }
  if (existing[0])
    await tx.query(`delete from channel_client_grants where id = $1`, [
      existing[0].id,
    ]);
  const ceiling = validateCeiling(scopes, scopes);
  const { rows } = await tx.query<{ id: string }>(
    `insert into channel_client_grants (channel_id, client_id, scope_ceiling, status)
     values ($1, $2, $3::text[], 'active') returning id`,
    [channel.id, clientId, ceiling],
  );
  await writeAudit(tx, ctx.actor, {
    action: 'grant.create',
    channelId: channel.id,
    clientId,
    detail: {
      channel: channel.slug,
      grantId: rows[0]!.id,
      status: 'active',
      ceiling,
      via: 'client.create',
      ...(existing[0] ? { replacesRevokedGrant: existing[0].id } : {}),
    },
  });
}
