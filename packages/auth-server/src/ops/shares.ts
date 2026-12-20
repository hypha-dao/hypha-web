import { SHARE_CEILING_SCOPES, type ChannelShareStatus } from './constants';
import { OpsError, inTransaction, type OpsContext, type Tx } from './context';
import { writeAudit } from './audit';
import type { ChannelRow } from './channels';

/**
 * Sharing between whole channels (#2785). Two sides, each with its own table and commands, so a
 * command for one side never changes the other's row:
 *
 * - `share create | end`: the sharing channel opens its Spaces to another (`channel_shares`).
 * - `include add | remove`: the receiving channel chooses whose Spaces its apps show
 *   (`channel_inclusions`).
 *
 * A pair has an effect only while both rows and both channels are active. Either side may act
 * first. Repeating a command changes nothing and writes no audit row; a side that ended can start
 * again, on the same row.
 *
 * The one exception to "never the other's row": `channel revoke` ends every row that names the
 * channel, on both sides. A revoked channel cannot come back, so there is no choice left to keep.
 */
export type SideResult = {
  /** The channel whose side was written. */
  channel: string;
  other: string;
  status: ChannelShareStatus;
  /** False when the row was already in that state. */
  changed: boolean;
};

export type ShareInput = { channelSlug: string; withSlug: string };
export type InclusionInput = { channelSlug: string; fromSlug: string };

/**
 * Reads both channels and locks them, always in the same order, so two commands on the same pair
 * (in either direction) wait for each other instead of deadlocking.
 */
async function lockPair(
  tx: Tx,
  slug: string,
  otherSlug: string,
): Promise<[ChannelRow, ChannelRow]> {
  if (slug === otherSlug)
    throw new OpsError(
      'invalid',
      `channel "${slug}" cannot be paired with itself`,
    );
  const { rows } = await tx.query<ChannelRow>(
    `select id, slug, display_name, status from channels
      where slug = any($1::text[]) order by id for update`,
    [[slug, otherSlug]],
  );
  const find = (wanted: string) => {
    const row = rows.find((r) => r.slug === wanted);
    if (!row) throw new OpsError('not_found', `no channel "${wanted}"`);
    return row;
  };
  return [find(slug), find(otherSlug)];
}

function refuseRevoked(...channels: ChannelRow[]): void {
  for (const channel of channels)
    if (channel.status === 'revoked')
      throw new OpsError('state', `channel "${channel.slug}" is revoked`);
}

type SideRow = { id: string; status: ChannelShareStatus };

/** `channelSlug` opens its Spaces to `withSlug`, read only. */
export async function createShare(
  ctx: OpsContext,
  input: ShareInput,
): Promise<SideResult> {
  return inTransaction(ctx, async (tx) => {
    const [channel, other] = await lockPair(
      tx,
      input.channelSlug,
      input.withSlug,
    );
    refuseRevoked(channel, other);
    const result = {
      channel: channel.slug,
      other: other.slug,
      status: 'active' as const,
    };
    const { rows } = await tx.query<SideRow>(
      `select id, status from channel_shares
        where channel_id = $1 and shared_with_channel_id = $2 for update`,
      [channel.id, other.id],
    );
    if (rows[0]?.status === 'active') return { ...result, changed: false };
    const ceiling = [...SHARE_CEILING_SCOPES];
    await tx.query(
      `insert into channel_shares (channel_id, shared_with_channel_id, scope_ceiling)
       values ($1, $2, $3::text[])
       on conflict (channel_id, shared_with_channel_id) do update
         set status = 'active', scope_ceiling = excluded.scope_ceiling,
             ended_at = null, updated_at = now()`,
      [channel.id, other.id, ceiling],
    );
    await writeAudit(tx, ctx.actor, {
      action: 'share.create',
      channelId: channel.id,
      detail: {
        channel: channel.slug,
        with: other.slug,
        ceiling,
        startedAgain: !!rows[0],
      },
    });
    return { ...result, changed: true };
  });
}

/** Ends the share. Whatever the channels' status, so a pair can always be taken apart. */
export async function endShare(
  ctx: OpsContext,
  input: ShareInput,
): Promise<SideResult> {
  return inTransaction(ctx, async (tx) => {
    const [channel, other] = await lockPair(
      tx,
      input.channelSlug,
      input.withSlug,
    );
    const { rows } = await tx.query<SideRow>(
      `select id, status from channel_shares
        where channel_id = $1 and shared_with_channel_id = $2 for update`,
      [channel.id, other.id],
    );
    if (!rows[0])
      throw new OpsError(
        'not_found',
        `channel "${channel.slug}" has never shared with "${other.slug}"`,
      );
    const result = {
      channel: channel.slug,
      other: other.slug,
      status: 'ended' as const,
    };
    if (rows[0].status === 'ended') return { ...result, changed: false };
    await tx.query(
      `update channel_shares set status = 'ended', ended_at = now(), updated_at = now() where id = $1`,
      [rows[0].id],
    );
    await writeAudit(tx, ctx.actor, {
      action: 'share.end',
      channelId: channel.id,
      detail: { channel: channel.slug, with: other.slug },
    });
    return { ...result, changed: true };
  });
}

/** `channelSlug` shows the Spaces of `fromSlug` in its apps, once that channel shares them. */
export async function addInclusion(
  ctx: OpsContext,
  input: InclusionInput,
): Promise<SideResult> {
  return inTransaction(ctx, async (tx) => {
    const [channel, other] = await lockPair(
      tx,
      input.channelSlug,
      input.fromSlug,
    );
    refuseRevoked(channel, other);
    const result = {
      channel: channel.slug,
      other: other.slug,
      status: 'active' as const,
    };
    const { rows } = await tx.query<SideRow>(
      `select id, status from channel_inclusions
        where channel_id = $1 and included_channel_id = $2 for update`,
      [channel.id, other.id],
    );
    if (rows[0]?.status === 'active') return { ...result, changed: false };
    await tx.query(
      `insert into channel_inclusions (channel_id, included_channel_id) values ($1, $2)
       on conflict (channel_id, included_channel_id) do update
         set status = 'active', ended_at = null, updated_at = now()`,
      [channel.id, other.id],
    );
    await writeAudit(tx, ctx.actor, {
      action: 'include.add',
      channelId: channel.id,
      detail: {
        channel: channel.slug,
        from: other.slug,
        startedAgain: !!rows[0],
      },
    });
    return { ...result, changed: true };
  });
}

/** Ends the inclusion. Whatever the channels' status, as `endShare`. */
export async function removeInclusion(
  ctx: OpsContext,
  input: InclusionInput,
): Promise<SideResult> {
  return inTransaction(ctx, async (tx) => {
    const [channel, other] = await lockPair(
      tx,
      input.channelSlug,
      input.fromSlug,
    );
    const { rows } = await tx.query<SideRow>(
      `select id, status from channel_inclusions
        where channel_id = $1 and included_channel_id = $2 for update`,
      [channel.id, other.id],
    );
    if (!rows[0])
      throw new OpsError(
        'not_found',
        `channel "${channel.slug}" has never included "${other.slug}"`,
      );
    const result = {
      channel: channel.slug,
      other: other.slug,
      status: 'ended' as const,
    };
    if (rows[0].status === 'ended') return { ...result, changed: false };
    await tx.query(
      `update channel_inclusions set status = 'ended', ended_at = now(), updated_at = now() where id = $1`,
      [rows[0].id],
    );
    await writeAudit(tx, ctx.actor, {
      action: 'include.remove',
      channelId: channel.id,
      detail: { channel: channel.slug, from: other.slug },
    });
    return { ...result, changed: true };
  });
}

/**
 * Ends every active share and inclusion that names a channel being revoked, on both sides, with an
 * audit row on the channel whose side each one is. The caller holds the channel's lock, which the
 * share and include commands need too, so none can start a pair with it meanwhile. Rows are locked
 * in one order, so two channels of the same pairs can be revoked at once.
 */
export async function endPairsOf(
  ctx: OpsContext,
  tx: Tx,
  channelId: string,
): Promise<number> {
  let ended = 0;
  for (const side of [
    {
      table: 'channel_shares',
      other: 'shared_with_channel_id',
      action: 'share.end',
      flag: 'with',
    },
    {
      table: 'channel_inclusions',
      other: 'included_channel_id',
      action: 'include.remove',
      flag: 'from',
    },
  ] as const) {
    const { rows } = await tx.query<{
      id: string;
      channel_id: string;
      slug: string;
      other_slug: string;
    }>(
      `select x.id, x.channel_id, a.slug, b.slug as other_slug
         from ${side.table} x
         join channels a on a.id = x.channel_id
         join channels b on b.id = x.${side.other}
        where x.status = 'active' and (x.channel_id = $1 or x.${side.other} = $1)
        order by x.id for update of x`,
      [channelId],
    );
    for (const row of rows) {
      await tx.query(
        `update ${side.table} set status = 'ended', ended_at = now(), updated_at = now() where id = $1`,
        [row.id],
      );
      await writeAudit(tx, ctx.actor, {
        action: side.action,
        channelId: row.channel_id,
        detail: {
          channel: row.slug,
          [side.flag]: row.other_slug,
          via: 'channel.revoke',
        },
      });
    }
    ended += rows.length;
  }
  return ended;
}

export type SharePair = {
  /** The channel that shares its Spaces. */
  from: string;
  /** The channel whose apps show them. */
  to: string;
  share: ChannelShareStatus | 'none';
  ceiling: string[] | null;
  inclusion: ChannelShareStatus | 'none';
  /** Both sides and both channels are active. Each Space's own settings still apply. */
  effective: boolean;
  /** Why it is not effective; empty when it is. */
  blockedBy: string[];
};

/** Every pair with a row on either side, ended ones included. Read-only. */
export async function listShares(
  ctx: Pick<OpsContext, 'pool'>,
): Promise<{ pairs: SharePair[] }> {
  const { rows } = await ctx.pool.query<{
    from_slug: string;
    from_status: string;
    to_slug: string;
    to_status: string;
    share: ChannelShareStatus | null;
    ceiling: string[] | null;
    inclusion: ChannelShareStatus | null;
  }>(
    `select a.slug as from_slug, a.status as from_status,
            b.slug as to_slug, b.status as to_status,
            s.status as share, s.scope_ceiling as ceiling, i.status as inclusion
       from channel_shares s
       full join channel_inclusions i
         on i.included_channel_id = s.channel_id and i.channel_id = s.shared_with_channel_id
       join channels a on a.id = coalesce(s.channel_id, i.included_channel_id)
       join channels b on b.id = coalesce(s.shared_with_channel_id, i.channel_id)
      order by a.slug, b.slug`,
  );
  return {
    pairs: rows.map((r) => {
      const share = r.share ?? 'none';
      const inclusion = r.inclusion ?? 'none';
      const blockedBy: string[] = [];
      if (share !== 'active') blockedBy.push(`share ${share}`);
      if (inclusion !== 'active') blockedBy.push(`inclusion ${inclusion}`);
      if (r.from_status !== 'active')
        blockedBy.push(`channel "${r.from_slug}" ${r.from_status}`);
      if (r.to_status !== 'active')
        blockedBy.push(`channel "${r.to_slug}" ${r.to_status}`);
      return {
        from: r.from_slug,
        to: r.to_slug,
        share,
        ceiling: r.ceiling,
        inclusion,
        effective: blockedBy.length === 0,
        blockedBy,
      };
    }),
  };
}
