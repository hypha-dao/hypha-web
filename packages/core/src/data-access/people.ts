import 'server-only';

import { HYPHA_CHANNEL_ID } from '@hypha-platform/storage-postgres';

import {
  findPersonBySub as findPersonBySubQuery,
  findPersonIdBySub as findPersonIdBySubQuery,
} from '../people/server/queries';
import { connectionFor } from './connection';
import type { DataRequest, ServiceActor } from './types';

export function findPersonBySub(
  request: DataRequest,
  input: Parameters<typeof findPersonBySubQuery>[0],
) {
  return findPersonBySubQuery(input, { db: connectionFor(request) });
}

/**
 * The person's id in a channel's database, found by subject; null when they have no row there.
 * The Hypha channel's database is the platform one, so the platform id is the local id and
 * nothing is read.
 */
export async function findChannelPersonId(
  request: { actor: ServiceActor; channelId: string },
  { sub, platformId }: { sub: string; platformId: number },
): Promise<number | null> {
  if (request.channelId === HYPHA_CHANNEL_ID) return platformId;
  return findPersonIdBySubQuery({ sub }, { db: connectionFor(request) });
}
