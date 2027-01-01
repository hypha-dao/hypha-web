export type SpaceSlugExists = { exists: boolean; spaceId?: number };

export const spaceSlugExistsEndpoint = (slug: string) =>
  `/api/v1/spaces/${encodeURIComponent(slug)}/exists`;

/** Whether the slug is taken, in any channel. `spaceId` only when a Hypha Space has it. */
export async function fetchSpaceSlugExists(
  endpoint: string,
  init?: RequestInit,
): Promise<SpaceSlugExists> {
  const res = await fetch(endpoint, init);
  if (!res.ok) {
    throw new Error(`Failed to check slug existence: ${res.statusText}`);
  }
  return (await res.json()) as SpaceSlugExists;
}

/** Signed in, so that the person's own left-over hold does not read as taken. */
export const asPerson = (authToken?: string | null) =>
  authToken ? { headers: { Authorization: `Bearer ${authToken}` } } : {};

export class SpaceSlugTakenError extends Error {
  constructor() {
    super('A Space with this link exists already.');
    this.name = 'SpaceSlugTakenError';
  }
}

/** The check must not hold up a Space for long: without an answer by then, it goes on. */
const CHECK_TIMEOUT_MS = 5_000;

/**
 * The slug checked again right before the wallet signs: the form's own check can be minutes old,
 * and a Space created on chain under a taken slug could not be saved (#2784). Throws only when the
 * slug is known to be taken; when the check itself fails, the write decides, as before.
 */
export async function assertSpaceSlugFree(
  slug: string,
  check: (
    endpoint: string,
    init?: RequestInit,
  ) => Promise<SpaceSlugExists> = fetchSpaceSlugExists,
  authToken?: string | null,
): Promise<void> {
  if (!slug) return;
  let found: SpaceSlugExists;
  try {
    found = await check(spaceSlugExistsEndpoint(slug), {
      cache: 'no-store',
      ...asPerson(authToken),
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
  } catch (error) {
    console.warn('[spaces/create] slug not checked before signing', error);
    return;
  }
  if (found.exists) throw new SpaceSlugTakenError();
}
