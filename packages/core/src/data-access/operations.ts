import 'server-only';

import {
  insertOperation as insertOperationQuery,
  isSpaceSlugTaken as isSpaceSlugTakenQuery,
  selectOperation as selectOperationQuery,
  selectOperationByKey as selectOperationByKeyQuery,
} from '../app-operations/server/store';
import { connectionFor } from './connection';
import type { DataRequest } from './types';

/**
 * App operations (#3010) live in the database of the app's channel, as the rows they produce:
 * every function here runs on the connection of the request's channel.
 */
export function selectOperation(
  request: DataRequest,
  where: Parameters<typeof selectOperationQuery>[0],
) {
  return selectOperationQuery(where, { db: connectionFor(request) });
}

export function selectOperationByKey(
  request: DataRequest,
  where: Parameters<typeof selectOperationByKeyQuery>[0],
) {
  return selectOperationByKeyQuery(where, { db: connectionFor(request) });
}

export function insertOperation(
  request: DataRequest,
  op: Parameters<typeof insertOperationQuery>[0],
  rule: Parameters<typeof insertOperationQuery>[1],
) {
  return insertOperationQuery(op, rule, { db: connectionFor(request) });
}

export function isSpaceSlugTaken(request: DataRequest, slug: string) {
  return isSpaceSlugTakenQuery(slug, { db: connectionFor(request) });
}
