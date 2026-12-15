import 'server-only';

import {
  findPersonBySub as findPersonBySubQuery,
  findPersonIdBySub as findPersonIdBySubQuery,
  insertPersonSubIfNone,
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
 * The same read for every channel (K155).
 */
export function findChannelPersonId(
  request: { actor: ServiceActor; channelId: string },
  input: Parameters<typeof findPersonIdBySubQuery>[0],
): Promise<number | null> {
  return findPersonIdBySubQuery(input, { db: connectionFor(request) });
}

/**
 * The person's row in a channel's database, added with the subject only when there is none
 * (K155): no name, email, avatar, slug or wallet address is copied. Only for a request that
 * passed every check; the row carries no rights.
 */
export function ensureChannelPerson(
  request: { actor: ServiceActor; channelId: string },
  input: Parameters<typeof insertPersonSubIfNone>[0],
): Promise<{ id: number; created: boolean }> {
  return insertPersonSubIfNone(input, { db: connectionFor(request) });
}
