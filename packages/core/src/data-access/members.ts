import 'server-only';

import {
  findPeopleByAddresses as findPeopleByAddressesQuery,
  findPeopleByIds as findPeopleByIdsQuery,
  findSpacesByAddresses as findSpacesByAddressesQuery,
} from '../people/server/member-roster-queries';
import { connectionFor } from './connection';
import type { DataRequest } from './types';

export type {
  RosterPersonRow,
  RosterSpaceRow,
} from '../people/server/member-roster-queries';

/** The people behind on-chain addresses (lowercase), for a space's member list. */
export function findPeopleByAddresses(
  request: DataRequest,
  input: Parameters<typeof findPeopleByAddressesQuery>[0],
) {
  return findPeopleByAddressesQuery(input, { db: connectionFor(request) });
}

/** People by id, for showing owners and team members of a Pipeline deal. */
export function findPeopleByIds(
  request: DataRequest,
  input: Parameters<typeof findPeopleByIdsQuery>[0],
) {
  return findPeopleByIdsQuery(input, { db: connectionFor(request) });
}

/** The spaces behind on-chain addresses (lowercase), for a space's member list. */
export function findSpacesByAddresses(
  request: DataRequest,
  input: Parameters<typeof findSpacesByAddressesQuery>[0],
) {
  return findSpacesByAddressesQuery(input, { db: connectionFor(request) });
}
