import 'server-only';

import {
  countRoomBindings as countRoomBindingsQuery,
  findPersonMatrixLinks as findPersonMatrixLinksQuery,
  findSignalRoom as findSignalRoomQuery,
  selectMatrixAccountNames as selectMatrixAccountNamesQuery,
} from '../coherence/server/signal-discussion-queries';
import { connectionFor } from './connection';
import type { DataRequest } from './types';

/** The room of one signal of one checked space. */
export function findSignalRoom(
  request: DataRequest,
  input: Parameters<typeof findSignalRoomQuery>[0],
) {
  return findSignalRoomQuery(input, { db: connectionFor(request) });
}

/** How many records point at a room; a signal's own room has exactly one. */
export function countRoomBindings(
  request: DataRequest,
  input: Parameters<typeof countRoomBindingsQuery>[0],
) {
  return countRoomBindingsQuery(input, { db: connectionFor(request) });
}

/** The person's Matrix accounts. Lookup by the account id until #2809. */
export function findPersonMatrixLinks(
  request: DataRequest,
  input: Parameters<typeof findPersonMatrixLinksQuery>[0],
) {
  return findPersonMatrixLinksQuery(input, { db: connectionFor(request) });
}

/** Profile names of Matrix accounts. Lookup by the account id until #2809. */
export function selectMatrixAccountNames(
  request: DataRequest,
  input: Parameters<typeof selectMatrixAccountNamesQuery>[0],
) {
  return selectMatrixAccountNamesQuery(input, { db: connectionFor(request) });
}
