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

/** A Space another channel shares with the asking one, and the source it is read from. */
export type SharedSpaceSource = {
  /** The sharing channel. */
  channel: { id: string; slug: string; name: string };
  /** What the share allows at most. */
  ceiling: string[];
  /** The on-chain id the index has for the slug. */
  web3SpaceId: number | null;
  source: ChannelSource;
};

export type FindSharedSpaceSourceInput = {
  slug: string;
  /** The channel of the request: the one that includes. */
  receiverChannelId: string;
  environment?: string;
};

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
    select sharer.id as channel_id, sharer.slug as channel_slug,
           sharer.display_name as channel_name, sh.scope_ceiling, x.web3_space_id,
           s.id as source_id, s.source_type, s.provider, s.secret_ref,
           sec.key_id as secret_key_id,
           extract(epoch from s.updated_at)::float8 as source_version
      from space_slugs x
      join channel_shares sh
        on sh.channel_id = x.channel_id and sh.shared_with_channel_id = ${receiverChannelId}::uuid
       and sh.status = 'active'
      join channel_inclusions i
        on i.channel_id = sh.shared_with_channel_id and i.included_channel_id = sh.channel_id
       and i.status = 'active'
      join channels sharer on sharer.id = sh.channel_id and sharer.status = 'active'
      join channels receiver
        on receiver.id = sh.shared_with_channel_id and receiver.status = 'active'
      join channel_sources s
        on s.channel_id = sharer.id and s.source_type = 'postgres'
       and s.purpose = ${MAIN_SOURCE_PURPOSE}
       and s.environment = ${environment ?? DEFAULT_SOURCE_ENVIRONMENT}
       and s.status = 'active' and ${REQUEST_READABLE_SOURCE}
      left join control_plane_secrets sec
        on s.secret_ref like 'enc:%' and sec.id::text = substr(s.secret_ref, 5)
     where x.slug = ${slug} and x.state = 'owned'
     limit 1`);
  const [row] = ((result as { rows?: Record<string, unknown>[] }).rows ??
    []) as Record<string, unknown>[];
  if (!row) return null;
  const channelId = String(row.channel_id);
  return {
    channel: {
      id: channelId,
      slug: String(row.channel_slug),
      name: String(row.channel_name),
    },
    ceiling: (row.scope_ceiling as string[] | null) ?? [],
    web3SpaceId: row.web3_space_id == null ? null : Number(row.web3_space_id),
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

/** Opens the source, so `connectionFor` can answer; Hypha's is the app's own database. */
export async function prepareSharedSource(
  source: ChannelSource,
): Promise<void> {
  if (source.channelId === HYPHA_CHANNEL_ID) return;
  await getChannelPools().prepare(source);
}
