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
import { REQUEST_READABLE_SOURCE } from './resolver';

/** A channel that shares with the asking one, and the source it is read from. */
export type SharedSource = {
  /** The sharing channel. */
  channel: { id: string; slug: string; name: string };
  /** What the share allows at most. */
  ceiling: string[];
  source: ChannelSource;
};

/** A Space another channel shares with the asking one, and the source it is read from. */
export type SharedSpaceSource = SharedSource & {
  /** The on-chain id the index has for the slug. */
  web3SpaceId: number | null;
};

export type FindSharedSpaceSourceInput = {
  slug: string;
  /** The channel of the request: the one that includes. */
  receiverChannelId: string;
  environment?: string;
};

const SHARED_SOURCE_COLUMNS = sql.raw(`
  sharer.id as channel_id, sharer.slug as channel_slug, sharer.display_name as channel_name,
  sh.scope_ceiling, s.id as source_id, s.source_type, s.provider, s.secret_ref,
  sec.key_id as secret_key_id, extract(epoch from s.updated_at)::float8 as source_version`);

/**
 * What must hold besides the share itself (`sh`): the receiver includes the sharer, both channels
 * are active, and the sharer's main source is active.
 */
const sharedSourceJoins = (environment: string) => sql`
  join channel_inclusions i
    on i.channel_id = sh.shared_with_channel_id and i.included_channel_id = sh.channel_id
   and i.status = 'active'
  join channels sharer on sharer.id = sh.channel_id and sharer.status = 'active'
  join channels receiver
    on receiver.id = sh.shared_with_channel_id and receiver.status = 'active'
  join channel_sources s
    on s.channel_id = sharer.id and s.source_type = 'postgres'
   and s.purpose = ${MAIN_SOURCE_PURPOSE} and s.environment = ${environment}
   and s.status = 'active' and ${REQUEST_READABLE_SOURCE}
  left join control_plane_secrets sec
    on s.secret_ref like 'enc:%' and sec.id::text = substr(s.secret_ref, 5)`;

/**
 * Where a slug of another channel is read from, when that channel shares with the asking one
 * (#2785). Every condition is read on every request, never cached: the index says the sharing
 * channel owns the slug, it shares with the receiver, the receiver includes it, both channels are
 * active, and the sharer's main source is active. One query; null when any is missing, without
 * saying which. The Space's own settings are the access policy's to check.
 */
export async function findSharedSpaceSource(
  { slug, receiverChannelId, environment }: FindSharedSpaceSourceInput,
  { db }: DbConfig = { db: connectionFor({ actor: CONTROL_PLANE_ACTOR }) },
): Promise<SharedSpaceSource | null> {
  const result = await db.execute(sql`
    select ${SHARED_SOURCE_COLUMNS}, x.web3_space_id
      from space_slugs x
      join channel_shares sh
        on sh.channel_id = x.channel_id and sh.shared_with_channel_id = ${receiverChannelId}::uuid
       and sh.status = 'active'
      ${sharedSourceJoins(environment ?? DEFAULT_SOURCE_ENVIRONMENT)}
     where x.slug = ${slug} and x.state = 'owned'
     limit 1`);
  const [row] = rowsOf(result);
  if (!row) return null;
  return {
    ...toSharedSource(row),
    web3SpaceId: row.web3_space_id == null ? null : Number(row.web3_space_id),
  };
}

type Row = Record<string, unknown>;
const rowsOf = (result: unknown) => (result as { rows?: Row[] }).rows ?? [];

function toSharedSource(row: Row): SharedSource {
  const channelId = String(row.channel_id);
  return {
    channel: {
      id: channelId,
      slug: String(row.channel_slug),
      name: String(row.channel_name),
    },
    ceiling: (row.scope_ceiling as string[] | null) ?? [],
    source: {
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

/**
 * Every channel that shares with the asking one, and the source each is read from (#2785). The same
 * conditions as `findSharedSpaceSource`, without a slug, read on every request and never cached. A
 * channel missing one of them is not in the answer. In the order lists read them: by channel slug.
 */
export async function findSharedSources(
  input: {
    /** The channel of the request: the one that includes. */
    receiverChannelId: string;
    environment: string;
  },
  { db }: DbConfig = { db: connectionFor({ actor: CONTROL_PLANE_ACTOR }) },
): Promise<SharedSource[]> {
  const result = await db.execute(sql`
    select ${SHARED_SOURCE_COLUMNS}
      from channel_shares sh
      ${sharedSourceJoins(input.environment)}
     where sh.shared_with_channel_id = ${input.receiverChannelId}::uuid
       and sh.status = 'active'
     order by sharer.slug collate "C"`);
  return rowsOf(result).map(toSharedSource);
}

/** How a response names a channel. */
export async function findChannelLabel(
  channelId: string,
  { db }: DbConfig = { db: connectionFor({ actor: CONTROL_PLANE_ACTOR }) },
): Promise<{ slug: string; name: string } | null> {
  const result = await db.execute(sql`
    select slug, display_name from channels where id = ${channelId}::uuid limit 1`);
  const [row] = rowsOf(result);
  return row
    ? { slug: String(row.slug), name: String(row.display_name) }
    : null;
}

/** Opens the source, so `connectionFor` can answer; Hypha's is the app's own database. */
export async function prepareSharedSource(
  source: ChannelSource,
): Promise<void> {
  if (source.channelId === HYPHA_CHANNEL_ID) return;
  await getChannelPools().prepare(source);
}
