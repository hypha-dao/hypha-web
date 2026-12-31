import 'server-only';

import {
  findBoundRoomIds as findBoundRoomIdsQuery,
  findPersonMatrixAccount as findPersonMatrixAccountQuery,
  findPersonMatrixLinks as findPersonMatrixLinksQuery,
  findRoomBindings as findRoomBindingsQuery,
  findSignalRoom as findSignalRoomQuery,
  selectMatrixAccountNames as selectMatrixAccountNamesQuery,
  selectMatrixAccountPeople as selectMatrixAccountPeopleQuery,
} from '../coherence/server/signal-discussion-queries';
export type { MatrixAccountPerson } from '../coherence/server/signal-discussion-queries';
import { linkSignalRoomIfNone as linkSignalRoomIfNoneQuery } from '../coherence/server/link-signal-room';
import { connectionFor } from './connection';
import type { DataRequest } from './types';

/** The room of one signal of one checked space. */
export function findSignalRoom(
  request: DataRequest,
  input: Parameters<typeof findSignalRoomQuery>[0],
) {
  return findSignalRoomQuery(input, { db: connectionFor(request) });
}

/** Link a discussion room to a signal of a checked space, only if it has none (#2610 batch 4a). */
export function linkSignalRoomIfNone(
  request: DataRequest,
  input: Parameters<typeof linkSignalRoomIfNoneQuery>[0],
) {
  return linkSignalRoomIfNoneQuery(input, { db: connectionFor(request) });
}

/** Which records point at a room; a signal's own room has that signal and nothing else. Compass rooms may also sit on their proposal document. */
export function findRoomBindings(
  request: DataRequest,
  input: Parameters<typeof findRoomBindingsQuery>[0],
) {
  return findRoomBindingsQuery(input, { db: connectionFor(request) });
}

/** Which of these rooms any record points at. */
export function findBoundRoomIds(
  request: DataRequest,
  input: Parameters<typeof findBoundRoomIdsQuery>[0],
) {
  return findBoundRoomIdsQuery(input, { db: connectionFor(request) });
}

/** The person's Matrix accounts, by person id (the account id never leaves the data layer). */
export function findPersonMatrixLinks(
  request: DataRequest,
  input: Parameters<typeof findPersonMatrixLinksQuery>[0],
) {
  return findPersonMatrixLinksQuery(input, { db: connectionFor(request) });
}

/** One person's Matrix account in one environment, or null. Lookup by the account id until #2809. */
export function findPersonMatrixAccount(
  request: DataRequest,
  input: Parameters<typeof findPersonMatrixAccountQuery>[0],
) {
  return findPersonMatrixAccountQuery(input, { db: connectionFor(request) });
}

/** Profile names of Matrix accounts. Lookup by the account id until #2809. */
export function selectMatrixAccountNames(
  request: DataRequest,
  input: Parameters<typeof selectMatrixAccountNamesQuery>[0],
) {
  return selectMatrixAccountNamesQuery(input, { db: connectionFor(request) });
}

/** Profile name and handle of Matrix accounts. Lookup by the account id until #2809. */
export function selectMatrixAccountPeople(
  request: DataRequest,
  input: Parameters<typeof selectMatrixAccountPeopleQuery>[0],
) {
  return selectMatrixAccountPeopleQuery(input, { db: connectionFor(request) });
}
