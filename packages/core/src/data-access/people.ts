import 'server-only';

import { HYPHA_CHANNEL_ID } from '@hypha-platform/storage-postgres';
import {
  findPersonBySub as findPersonBySubQuery,
  findPersonIdBySub as findPersonIdBySubQuery,
  findPublicProfilesBySubs,
  insertPersonSubIfNone,
  type PublicProfileRow,
} from '../people/server/queries';
import { connectionFor } from './connection';
import type { DataRequest, ServiceActor, SharedReadCtx } from './types';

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

const PUBLIC_PROFILES: ServiceActor = {
  kind: 'service',
  name: 'public-profiles',
};

/**
 * Public profiles from the central record (the platform database), by subject. No limit on the
 * number of subjects; one with no central profile is not in the answer.
 */
export function findPublicProfiles(
  subs: readonly string[],
): Promise<PublicProfileRow[]> {
  return findPublicProfilesBySubs(
    { subs },
    { db: connectionFor({ actor: PUBLIC_PROFILES }) },
  );
}

/**
 * The central profiles, by subject, of the authors a channel's rows name (#2787). A channel keeps
 * only the subject of a person, so names are read from the platform: one read for all of them. On
 * the Hypha channel the rows already are the central record, and nothing more is read.
 *
 * Trust: the subject comes from the channel's own database. That is fine while Hypha manages every
 * channel's database. One run by somebody else could name any person as an author: decide how to
 * check that before accepting one.
 */
export async function findAuthorProfiles(
  request: Pick<DataRequest | SharedReadCtx, 'channelId'>,
  authors: readonly (PublicProfileRow | null)[],
): Promise<ReadonlyMap<string, PublicProfileRow>> {
  const named = authors.filter((author) => author !== null);
  const profiles =
    request.channelId === HYPHA_CHANNEL_ID
      ? named
      : await findPublicProfiles(
          named.flatMap(({ sub }) => (sub === null ? [] : [sub])),
        );
  return new Map(
    profiles.flatMap((profile) =>
      profile.sub === null ? [] : [[profile.sub, profile] as const],
    ),
  );
}
