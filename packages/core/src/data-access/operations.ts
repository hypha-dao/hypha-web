import 'server-only';

import {
  insertOperation as insertOperationQuery,
  isSpaceSlugTaken as isSpaceSlugTakenQuery,
  selectOperation as selectOperationQuery,
  selectOperationByKey as selectOperationByKeyQuery,
} from '../app-operations/server/store';
import {
  claimForSigning as claimForSigningQuery,
  confirmSpaceCreate as confirmSpaceCreateQuery,
  failOperation as failOperationQuery,
  recordUserOpHash as recordUserOpHashQuery,
  recordWalletError as recordWalletErrorQuery,
  rejectOperation as rejectOperationQuery,
  noteWriteFailure as noteWriteFailureQuery,
  saveCheck as saveCheckQuery,
  selectEarlierTries as selectEarlierTriesQuery,
  selectOperationById as selectOperationByIdQuery,
} from '../app-operations/server/approval-store';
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

// The approval page's steps and the confirm (#3010). The page is not an API request: it runs as
// a named part of the platform on the channel the operation belongs to.

export function selectOperationById(request: DataRequest, id: string) {
  return selectOperationByIdQuery(id, { db: connectionFor(request) });
}

export function selectEarlierTries(
  request: DataRequest,
  where: Parameters<typeof selectEarlierTriesQuery>[0],
) {
  return selectEarlierTriesQuery(where, { db: connectionFor(request) });
}

export function claimOperationForSigning(
  request: DataRequest,
  where: Parameters<typeof claimForSigningQuery>[0],
  at: Parameters<typeof claimForSigningQuery>[1],
) {
  return claimForSigningQuery(where, at, { db: connectionFor(request) });
}

export function rejectOperation(
  request: DataRequest,
  where: Parameters<typeof rejectOperationQuery>[0],
  at: Parameters<typeof rejectOperationQuery>[1],
) {
  return rejectOperationQuery(where, at, { db: connectionFor(request) });
}

export function recordOperationUserOpHash(
  request: DataRequest,
  where: Parameters<typeof recordUserOpHashQuery>[0],
  value: Parameters<typeof recordUserOpHashQuery>[1],
) {
  return recordUserOpHashQuery(where, value, { db: connectionFor(request) });
}

export function recordOperationWalletError(
  request: DataRequest,
  where: Parameters<typeof recordWalletErrorQuery>[0],
  at: Parameters<typeof recordWalletErrorQuery>[1],
) {
  return recordWalletErrorQuery(where, at, { db: connectionFor(request) });
}

export function failOperation(
  request: DataRequest,
  id: string,
  value: Parameters<typeof failOperationQuery>[1],
) {
  return failOperationQuery(id, value, { db: connectionFor(request) });
}

export function noteOperationWriteFailure(
  request: DataRequest,
  id: string,
  failure: Parameters<typeof noteWriteFailureQuery>[1],
) {
  return noteWriteFailureQuery(id, failure, { db: connectionFor(request) });
}

export function saveOperationCheck(
  request: DataRequest,
  id: string,
  check: Parameters<typeof saveCheckQuery>[1],
) {
  return saveCheckQuery(id, check, { db: connectionFor(request) });
}

export function confirmSpaceCreate(
  request: DataRequest,
  op: Parameters<typeof confirmSpaceCreateQuery>[0],
  space: Parameters<typeof confirmSpaceCreateQuery>[1],
  at: Parameters<typeof confirmSpaceCreateQuery>[2],
) {
  return confirmSpaceCreateQuery(op, space, at, { db: connectionFor(request) });
}
