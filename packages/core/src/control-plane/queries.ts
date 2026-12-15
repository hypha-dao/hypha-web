import 'server-only';

import { and, eq } from 'drizzle-orm';
import {
  channelSources,
  channels,
  clientProfiles,
  DEFAULT_SOURCE_ENVIRONMENT,
  MAIN_SOURCE_PURPOSE,
  type Channel,
  type ChannelSource,
  type ClientProfile,
} from '@hypha-platform/storage-postgres';
import { connectionFor } from '../data-access/connection';
import type { DataRequest, ServiceActor } from '../data-access/types';
import type { DbConfig } from '../common/server/types';

/**
 * Who reads the platform tables: a named part of the platform, never a person or a client.
 * The tables live in the platform database whatever channel a request is for.
 */
export const CONTROL_PLANE_ACTOR: ServiceActor = {
  kind: 'service',
  name: 'control-plane',
};

const platformRequest: DataRequest = { actor: CONTROL_PLANE_ACTOR };

function platformConnection(): DbConfig {
  return { db: connectionFor(platformRequest) };
}

/**
 * Everything needed to route a client's requests: its profile, its channel and the channel's
 * active Postgres source for the environment, or `null` for `source` when it has none.
 * Statuses are returned as stored; deciding what a status means is the caller's job.
 */
export type ClientRoute = {
  profile: ClientProfile;
  channel: Channel;
  source: ChannelSource | null;
};

export type FindClientRouteOptions = {
  /** The source environment to route to; `production` unless named. */
  environment?: string;
};

/**
 * One query: client profile → its channel → the channel's active Postgres source in the
 * environment. `null` when the client has no profile. Pure read, no cache.
 */
export async function findClientRoute(
  clientId: string,
  { environment = DEFAULT_SOURCE_ENVIRONMENT }: FindClientRouteOptions = {},
  { db }: DbConfig = platformConnection(),
): Promise<ClientRoute | null> {
  const [row] = await db
    .select({
      profile: clientProfiles,
      channel: channels,
      source: channelSources,
    })
    .from(clientProfiles)
    .innerJoin(channels, eq(channels.id, clientProfiles.channelId))
    .leftJoin(
      channelSources,
      and(
        eq(channelSources.channelId, channels.id),
        eq(channelSources.sourceType, 'postgres'),
        eq(channelSources.purpose, MAIN_SOURCE_PURPOSE),
        eq(channelSources.environment, environment),
        eq(channelSources.status, 'active'),
      ),
    )
    .where(eq(clientProfiles.clientId, clientId))
    .limit(1);
  if (!row) return null;
  return { profile: row.profile, channel: row.channel, source: row.source };
}

/** The channel with this slug, whatever its status, or `null`. Pure read, no cache. */
export async function findChannelBySlug(
  slug: string,
  { db }: DbConfig = platformConnection(),
): Promise<Channel | null> {
  const [channel] = await db
    .select()
    .from(channels)
    .where(eq(channels.slug, slug))
    .limit(1);
  return channel ?? null;
}
