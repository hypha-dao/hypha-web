/**
 * One SWR key per URL.
 *
 * SWR shares a request and its cached answer between hooks only when their
 * keys serialize to the same value: `'/x'`, `['/x']` and `['/x', token]` are
 * three entries and three requests for one URL. Every reader, `mutate` and
 * `preload` of the endpoints below takes its key from here.
 *
 * What is stored under a key is the parsed JSON body exactly as the route
 * returned it. A reader that needs another shape derives it after `useSWR`,
 * never in the fetcher: the entry is shared.
 *
 * None of these keys carries the caller's token. That is only right for a
 * route whose answer does not depend on who asks; each builder says what was
 * checked. A route that answers by caller is either not listed here or says
 * how its readers stay apart.
 *
 * Pure (no React, no fetch): safe to import anywhere.
 */

/** `GET /api/v1/spaces` with a query, e.g. `/api/v1/spaces?parentOnly=false`. */
export type SpacesListKey = readonly [endpoint: string];

/**
 * Key of one `GET /api/v1/spaces?...` list (path and query, no origin).
 * Public: the route reads no `Authorization` header.
 */
export const spacesListKey = (endpoint: string): SpacesListKey => [endpoint];

/** Every space on the platform, sub-spaces included. */
export const ALL_SPACES_ENDPOINT = '/api/v1/spaces?parentOnly=false';

/** Key of {@link ALL_SPACES_ENDPOINT}. Cached value: `Space[]`. */
export const allSpacesKey = (): SpacesListKey =>
  spacesListKey(ALL_SPACES_ENDPOINT);

/**
 * `GET /api/v1/spaces/{slug}`. Cached value: `Space`. Public: the route reads
 * no `Authorization` header. The slug is not encoded, as its readers and
 * `mutate` callers have always written it.
 */
export const spaceBySlugKey = (spaceSlug: string): string =>
  `/api/v1/spaces/${spaceSlug}`;

/**
 * `GET /api/v1/spaces/{slug}/organisation`. Cached value: `Space[]` (the
 * organisation tree of the space). Public: the route reads no `Authorization`
 * header, so the signed-in and signed-out answers are the same.
 */
export const spaceOrganisationKey = (spaceSlug: string): string =>
  `/api/v1/spaces/${spaceSlug}/organisation`;

/** `GET /api/v1/spaces/{slug}/energy` (path). */
export const spaceEnergyEndpoint = (spaceSlug: string): string =>
  `/api/v1/spaces/${encodeURIComponent(spaceSlug)}/energy`;

/**
 * Key of {@link spaceEnergyEndpoint}. Cached value: the energy response.
 *
 * The route answers by caller (a restricted space needs a member's token),
 * and the key has never carried the token: every writer of this entry sends
 * the session's current token and waits for the session to be known first.
 */
export const spaceEnergyKey = (spaceSlug: string): readonly [string] => [
  spaceEnergyEndpoint(spaceSlug),
];

/**
 * One page of `GET /api/v1/spaces/{slug}/members`. Not an SWR key: the roster
 * answers by caller, and its readers store different things (one page, every
 * page, a derived list). They share the page requests themselves through
 * `sharedGet`, which keeps callers with different tokens apart.
 */
/**
 * How long a roster page one reader fetched may be taken by a reader that
 * only needs a recent roster (`sharedGet`'s `keepMs` / `acceptAgeMs`): the
 * discussion thread's mention list mounts some seconds after the page's own
 * rosters have read the same page with the same token. A roster reader never
 * takes a kept page itself, and a roster change drops the kept pages
 * (`forgetSharedGets`).
 */
export const ROSTER_PAGE_REUSE_MS = 60_000;

export const spaceMembersPageUrl = (
  spaceSlug: string,
  page: number,
  pageSize: number,
): string =>
  `/api/v1/spaces/${encodeURIComponent(
    spaceSlug,
  )}/members?page=${page}&pageSize=${pageSize}`;
