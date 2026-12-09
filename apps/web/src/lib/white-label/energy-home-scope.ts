import { WL_SPACE_HEADER } from './constants';

/**
 * Server only. The energy home on a mapped host: the host's own Space only,
 * without the Space's bank details (a host shows the treasury address and its
 * QR, never bank lines). A request without the Space header (the main app)
 * gets everything, as before. Pure apart from reading the request header.
 */

/** The host's Space slug, or `null` on the main app. */
export function mappedHostSpaceSlug(
  request: Pick<Request, 'headers'>,
): string | null {
  return request.headers.get(WL_SPACE_HEADER)?.trim() || null;
}

/** The Spaces to load: all on the main app, the host's own on a host. */
export function spacesForEnergyHome<T extends { slug?: string | null }>(
  spaces: readonly T[],
  hostSpaceSlug: string | null,
): T[] {
  if (hostSpaceSlug === null) return [...spaces];
  return spaces.filter((space) => space.slug === hostSpaceSlug);
}

/** A community row as a host may receive it: no bank block. */
export function communityForEnergyHome<T extends { bank: unknown }>(
  community: T,
  hostSpaceSlug: string | null,
): T {
  return hostSpaceSlug === null ? community : { ...community, bank: null };
}
