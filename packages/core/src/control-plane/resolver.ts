import 'server-only';

import { sql } from 'drizzle-orm';
import {
  DEFAULT_SOURCE_ENVIRONMENT,
  HYPHA_CHANNEL_ID,
  MAIN_SOURCE_PURPOSE,
} from '@hypha-platform/storage-postgres';
import { connectionFor } from '../data-access/connection';
import type { DbConfig } from '../common/server/types';
import type { ChannelSource } from '../data-access/sources/channel-pools';
import { getChannelPools } from '../data-access/sources/instance';
import { CONTROL_PLANE_ACTOR } from './queries';

/**
 * The edge resolver of #2781 PR 4: which channel a request is for, whether the channel lets the
 * client in, and the channel's data source. Read on every request, never cached (D4, D6): a
 * suspended channel or grant is refused at the next request. The connection pool of a channel's
 * source may be kept open (keyed by source and key, see `channel-pools.ts`); its status is not.
 *
 * The source environment is always named by the caller (K120); production unless told otherwise.
 */

/**
 * SQL test on a `channel_sources` row aliased `s`: a source the request path can read (an `env:`
 * name the secret store accepts, or an app-tier `enc:` secret: requests hold the app key only).
 * The same test as the ops script's `REQUEST_READABLE_SOURCE_SQL`, so activation, `reconcile` and
 * requests agree.
 */
export const REQUEST_READABLE_SOURCE = sql.raw(`(
  (s.secret_ref ~ '^env:[A-Z][A-Z0-9_]{0,127}$' and s.secret_ref ~ '_(DB|DATABASE)_URL$')
  or exists (select 1 from control_plane_secrets k
              where 'enc:' || k.id::text = s.secret_ref and k.tier = 'app'))`);

function platform(): DbConfig {
  return { db: connectionFor({ actor: CONTROL_PLANE_ACTOR }) };
}

type Row = Record<string, unknown>;
const rowsOf = (result: unknown): Row[] =>
  ((result as { rows?: Row[] }).rows ?? []) as Row[];

/** What the MCP URL of a channel needs before any token is read: is the channel served at all. */
export type ServedChannel = {
  id: string;
  slug: string;
};

/**
 * The channel a URL names, when it can be served: active, with an active main source in the
 * environment. Null otherwise, whatever the reason, so a caller cannot tell an unknown channel
 * from an inactive one. One query. The channel's MCP resource row (its "MCP on" switch, K152) is
 * the authorization server's to answer (`isResourceEnabled`); the app asks both.
 */
export async function findServedChannel(
  input: { slug: string; environment?: string },
  { db }: DbConfig = platform(),
): Promise<ServedChannel | null> {
  const environment = input.environment ?? DEFAULT_SOURCE_ENVIRONMENT;
  const result = await db.execute(sql`
    select ch.id, ch.slug
      from channels ch
      join channel_sources s
        on s.channel_id = ch.id and s.source_type = 'postgres'
       and s.purpose = ${MAIN_SOURCE_PURPOSE} and s.environment = ${environment}
       and s.status = 'active' and ${REQUEST_READABLE_SOURCE}
     where ch.slug = ${input.slug} and ch.status = 'active'
     limit 1`);
  const [row] = rowsOf(result);
  return row ? { id: String(row.id), slug: String(row.slug) } : null;
}

/** Why a request cannot go on in its channel. Code names; the edge words them for people. */
export type ChannelRefusalCode =
  | 'channel_inactive'
  | 'grant_missing'
  | 'grant_inactive'
  | 'source_unavailable'
  | 'mixed_channels';

export type ChannelAccess =
  | {
      ok: true;
      channelId: string;
      slug: string;
      /** The grant's scope ceiling: no token scope outside it is used. */
      ceiling: string[];
      /** Whether the channel's signal votes are also recorded on chain (it can opt out). */
      publishVotesOnChain: boolean;
    }
  | { ok: false; code: ChannelRefusalCode };

/** The rows `decideChannelAccess` reads, as stored. */
export type ChannelAccessRow = {
  channel: {
    id: string;
    slug: string;
    status: string;
    publishVotesOnChain: boolean;
  } | null;
  grant: { status: string; ceiling: string[] } | null;
  ownChannelId: string | null;
  source: ChannelSource | null;
};

export type ChannelAccessInput = {
  clientId: string;
  /**
   * The channel the request is for: the slug of the MCP URL (`/mcp/<slug>`, the legacy `/mcp` is
   * `hypha`). Null for a surface with no channel in its URL (the API): the client's own channel.
   */
  channelSlug: string | null;
  /**
   * The channels the token's resources name: an MCP resource's slug, or null for a resource of
   * the client's own channel (the API). Every one must be the request's channel (PR 3b refuses
   * to issue such a token; this refuses one all the same).
   */
  audienceChannels: readonly (string | null)[];
  environment?: string;
};

/**
 * The decision, without input or output: channel active, grant (channel, client) present and
 * active, the token's resources all on that channel, an active main source. A `pending` channel is
 * refused like a suspended one (K146 question 17).
 */
export function decideChannelAccess(
  input: Pick<ChannelAccessInput, 'audienceChannels'>,
  row: ChannelAccessRow,
): ChannelAccess {
  const { channel } = row;
  if (!channel) return { ok: false, code: 'channel_inactive' };
  // A token the resource never accepts is refused the same way whatever the channel's state.
  for (const named of input.audienceChannels) {
    const onChannel =
      named === null ? row.ownChannelId === channel.id : named === channel.slug;
    if (!onChannel) return { ok: false, code: 'mixed_channels' };
  }
  if (channel.status !== 'active')
    return { ok: false, code: 'channel_inactive' };
  if (!row.grant) return { ok: false, code: 'grant_missing' };
  if (row.grant.status !== 'active')
    return { ok: false, code: 'grant_inactive' };
  if (!row.source) return { ok: false, code: 'source_unavailable' };
  return {
    ok: true,
    channelId: channel.id,
    slug: channel.slug,
    ceiling: [...row.grant.ceiling],
    publishVotesOnChain: channel.publishVotesOnChain,
  };
}

/**
 * One query: the channel (by slug, or the client's own), the client's grant on it, the client's
 * own channel, and the channel's active main source in the environment with the key id of its
 * secret (an `enc:` reference's row; null for `env:`).
 */
export async function readChannelAccess(
  input: ChannelAccessInput,
  { db }: DbConfig = platform(),
): Promise<ChannelAccessRow> {
  const environment = input.environment ?? DEFAULT_SOURCE_ENVIRONMENT;
  const result = await db.execute(sql`
    with own as (
      select p.channel_id from client_profiles p where p.client_id = ${input.clientId}
    ), target as (
      select ch.id, ch.slug, ch.status, ch.publish_votes_onchain
        from channels ch
       where (${input.channelSlug}::text is not null and ch.slug = ${input.channelSlug})
          or (${input.channelSlug}::text is null and ch.id = (select channel_id from own))
       limit 1
    )
    select t.id as channel_id, t.slug as channel_slug, t.status as channel_status,
           t.publish_votes_onchain as channel_publish_votes,
           g.status as grant_status, g.scope_ceiling as grant_ceiling,
           (select channel_id from own) as own_channel_id,
           s.id as source_id, s.source_type, s.provider, s.secret_ref,
           sec.key_id as secret_key_id,
           extract(epoch from s.updated_at)::float8 as source_version
      from (select 1) one
      left join target t on true
      left join channel_client_grants g
        on g.channel_id = t.id and g.client_id = ${input.clientId}
      left join channel_sources s
        on s.channel_id = t.id and s.source_type = 'postgres'
       and s.purpose = ${MAIN_SOURCE_PURPOSE} and s.environment = ${environment}
       and s.status = 'active' and ${REQUEST_READABLE_SOURCE}
      left join control_plane_secrets sec
        on s.secret_ref like 'enc:%' and sec.id::text = substr(s.secret_ref, 5)
     limit 1`);
  const [row] = rowsOf(result);
  if (!row || row.channel_id == null)
    return {
      channel: null,
      grant: null,
      ownChannelId: (row?.own_channel_id as string | null) ?? null,
      source: null,
    };
  const channelId = String(row.channel_id);
  return {
    channel: {
      id: channelId,
      slug: String(row.channel_slug),
      status: String(row.channel_status),
      // A row from before the column existed reads as on (the column's default).
      publishVotesOnChain: row.channel_publish_votes !== false,
    },
    grant:
      row.grant_status == null
        ? null
        : {
            status: String(row.grant_status),
            ceiling: (row.grant_ceiling as string[] | null) ?? [],
          },
    ownChannelId: (row.own_channel_id as string | null) ?? null,
    source:
      row.source_id == null
        ? null
        : {
            id: String(row.source_id),
            channelId,
            sourceType: String(row.source_type),
            provider: String(row.provider),
            secretRef: String(row.secret_ref),
            secretKeyId: (row.secret_key_id as string | null) ?? null,
            version: Number(row.source_version),
          },
  };
}

export type ResolveChannelDeps = {
  read?: (input: ChannelAccessInput) => Promise<ChannelAccessRow>;
  /** Opens the channel's source so `connectionFor` can answer; the Hypha channel never calls it. */
  prepare?: (source: ChannelSource) => Promise<void>;
};

/**
 * Reads and decides, then opens the channel's source (not Hypha's: it keeps the app's database).
 * A source that cannot be opened (no secret, wrong key, no adapter) is `source_unavailable`; the
 * failure is logged by code only.
 */
export async function resolveChannelAccess(
  input: ChannelAccessInput,
  deps: ResolveChannelDeps = {},
): Promise<ChannelAccess> {
  const row = await (deps.read ?? ((i) => readChannelAccess(i)))(input);
  const access = decideChannelAccess(input, row);
  if (!access.ok || access.channelId === HYPHA_CHANNEL_ID) return access;
  try {
    await (deps.prepare ?? ((s) => getChannelPools().prepare(s)))(row.source!);
  } catch (error) {
    const e = error as { name?: string; code?: string };
    console.warn('[control-plane] channel source could not be opened', {
      channelId: access.channelId,
      sourceId: row.source?.id,
      name: e?.name,
      code: e?.code,
    });
    return { ok: false, code: 'source_unavailable' };
  }
  return access;
}
