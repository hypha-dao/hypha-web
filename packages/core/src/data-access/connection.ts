import 'server-only';

import { db, HYPHA_CHANNEL_ID } from '@hypha-platform/storage-postgres';
import { isOpenedSharedCtx } from './shared-context';
import type { DataRequest, SharedReadCtx, SharedSourceCtx } from './types';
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
 * A person reads only the channel they were bound to (`bindCallerToChannel`), Hypha's database
 * included: their ids are that channel's. A Space shared from another channel is read with the
 * context `access/shared-sources.ts` opened for it, and with no other. A guest reads no database:
 * the policy uses one for a decision that only needs the chain.
 *
 * Synchronous on purpose: data functions take a connection, never a promise of one.
 */
export function connectionFor(
  request: DataRequest | SharedReadCtx | SharedSourceCtx,
): Connection {
  const { actor, channelId } = request;
  if (channelId === undefined) {
    // Only a named part of the platform reads without a channel; a person never does.
    if (actor.kind !== 'service')
      throw new Error('a person request must name its channel');
    return db;
  }
  if (actor.kind === 'visitor' && !isOpenedSharedCtx(request))
    throw new Error('a shared read must be opened for its request');
  if (actor.kind === 'guest')
    throw new Error('a guest request reads no database');
  if (actor.kind === 'user' && actor.channelId !== channelId)
    throw new Error('a person request must stay in its own channel');
  if (channelId === HYPHA_CHANNEL_ID) return db;
  return getChannelPools().connection(channelId);
}
