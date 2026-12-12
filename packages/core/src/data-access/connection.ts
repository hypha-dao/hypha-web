import 'server-only';

import { db, HYPHA_CHANNEL_ID } from '@hypha-platform/storage-postgres';
import type { DataRequest } from './types';
import { getChannelPools } from './sources/instance';

/** A connection that supports transactions (the pool driver). */
export type Connection = typeof db;

/**
 * The one resolver: maps a request (who is acting, and in which channel) to the database
 * connection its data functions run on (#2781 PR 4).
 *
 * - The Hypha channel, and a platform read (a service with no channel), get the app's own
 *   database: unchanged for Hypha, previews keep their branch database.
 * - Another channel gets the pool of its main source. The edge opened it when it resolved the
 *   request (channel active, grant active, source active, read on every request); a channel the
 *   edge did not resolve has no pool, and the call throws rather than fall back to any database.
 *
 * Synchronous on purpose: data functions take a connection, never a promise of one.
 */
export function connectionFor(request: DataRequest): Connection {
  const { channelId } = request;
  if (channelId === undefined) {
    // Only a named part of the platform reads without a channel; a person never does.
    if (request.actor.kind !== 'service')
      throw new Error('a person request must name its channel');
    return db;
  }
  if (channelId === HYPHA_CHANNEL_ID) return db;
  return getChannelPools().connection(channelId);
}
