import 'server-only';

import {
  allowSlugRetry as allowSlugRetryQuery,
  claimSpace as claimSpaceQuery,
  findOwnedSlugs as findOwnedSlugsQuery,
  isSlugFree as isSlugFreeQuery,
  isSlugTakenBeyondHypha as isSlugTakenBeyondHyphaQuery,
  releaseFormHold as releaseFormHoldQuery,
  reserveFormSlug as reserveFormSlugQuery,
  releaseSlug as releaseSlugQuery,
  reserveSlug as reserveSlugQuery,
} from '../space-index/server/store';
import { connectionFor } from './connection';

export { FORM_HOLD_PREFIX } from '../space-index/server/store';
export type { SlugHolder } from '../space-index/server/store';
import type { ServiceActor } from './types';

/**
 * The Space-to-channel index (#2784) lives in the platform database whatever channel a request is
 * for, so these functions take no request: a named part of the platform reads and writes it.
 */
const SPACE_INDEX_ACTOR: ServiceActor = {
  kind: 'service',
  name: 'space-index',
};

const platform = () => ({ db: connectionFor({ actor: SPACE_INDEX_ACTOR }) });

export function isSlugFree(
  slug: string,
  by: Parameters<typeof isSlugFreeQuery>[1],
) {
  return isSlugFreeQuery(slug, by, platform());
}

export function reserveSlug(
  slug: string,
  holder: Parameters<typeof reserveSlugQuery>[1],
  at: Parameters<typeof reserveSlugQuery>[2],
) {
  return reserveSlugQuery(slug, holder, at, platform());
}

export function allowSlugRetry(
  slug: string,
  holder: Parameters<typeof allowSlugRetryQuery>[1],
  at: Parameters<typeof allowSlugRetryQuery>[2],
) {
  return allowSlugRetryQuery(slug, holder, at, platform());
}

export function releaseSlug(
  slug: string,
  holder: Parameters<typeof releaseSlugQuery>[1],
  which: Parameters<typeof releaseSlugQuery>[2] = {},
) {
  return releaseSlugQuery(slug, holder, which, platform());
}

export function claimSpace(
  slug: string,
  holder: Parameters<typeof claimSpaceQuery>[1],
  space: Parameters<typeof claimSpaceQuery>[2],
) {
  return claimSpaceQuery(slug, holder, space, platform());
}

export function isSlugTakenBeyondHypha(
  slug: string,
  at: Parameters<typeof isSlugTakenBeyondHyphaQuery>[1],
) {
  return isSlugTakenBeyondHyphaQuery(slug, at, platform());
}

export function findOwnedSlugs(channelId: string, slugs: readonly string[]) {
  return findOwnedSlugsQuery(channelId, slugs, platform());
}

export function reserveFormSlug(
  slug: string,
  sub: string,
  at: Parameters<typeof reserveFormSlugQuery>[2],
) {
  return reserveFormSlugQuery(slug, sub, at, platform());
}

export function releaseFormHold(slug: string, sub: string) {
  return releaseFormHoldQuery(slug, sub, platform());
}
