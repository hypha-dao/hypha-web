import {
  SpaceSlugTakenError,
  assertSpaceSlugFree,
  fetchSpaceSlugExists,
} from './space-slug-exists';

export const spaceSlugHoldEndpoint = (slug: string) =>
  `/api/v1/spaces/${encodeURIComponent(slug)}/hold`;

/** Holding must not hold up a Space for long: without an answer by then, it is only checked. */
const HOLD_TIMEOUT_MS = 5_000;

/** Slugs this tab is creating a Space under: its own hold must not read as taken in the form. */
const heldHere = new Set<string>();
export const isSlugHeldHere = (slug: string) => heldHere.has(slug);
/** The try is over; the hold, if any, is dealt with by the save or a release. */
export const endSpaceSlugTry = (slug: string) => {
  heldHere.delete(slug);
};

/**
 * Holds the slug for the signed-in person right before the wallet signs, so that nobody can take it
 * while the Space is created. Throws only when the slug is known to be taken. When nothing could be
 * held (signed out, a failed or slow request), the slug is checked instead and the write decides.
 *
 * Returns whether to release when the try ends without a saved Space: also after a request with no
 * answer, which may have held it.
 */
export async function holdSpaceSlug(
  slug: string,
  authToken: string | null | undefined,
  {
    request = fetch,
    check = fetchSpaceSlugExists,
  }: { request?: typeof fetch; check?: typeof fetchSpaceSlugExists } = {},
): Promise<{ release: boolean }> {
  if (!slug) return { release: false };
  const asked = Boolean(authToken);
  let result: unknown;
  if (authToken) {
    heldHere.add(slug);
    try {
      const res = await request(spaceSlugHoldEndpoint(slug), {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(HOLD_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Failed to hold the slug: ${res.status}`);
      ({ result } = (await res.json()) as { result?: unknown });
    } catch (error) {
      console.warn('[spaces/create] slug not held before signing', error);
    }
  }
  try {
    if (result === 'taken') throw new SpaceSlugTakenError();
    if (result === 'held') return { release: true };
    try {
      await assertSpaceSlugFree(slug, check, authToken);
    } catch (error) {
      // No answer, and now it reads taken: it may be this very request's own late hold. Given
      // back and asked once more.
      if (!(error instanceof SpaceSlugTakenError) || !asked || result) {
        throw error;
      }
      await releaseSpaceSlug(slug, authToken, request);
      heldHere.add(slug);
      await assertSpaceSlugFree(slug, check, authToken);
    }
  } catch (error) {
    heldHere.delete(slug);
    throw error;
  }
  // Nothing was held when the server said so; otherwise it may have been.
  return { release: asked && result !== 'skipped' };
}

/** Gives the hold back. Never fails: a hold that stays runs out by itself. */
export async function releaseSpaceSlug(
  slug: string,
  authToken: string | null | undefined,
  request: typeof fetch = fetch,
): Promise<void> {
  if (!slug || !authToken) return;
  try {
    await request(spaceSlugHoldEndpoint(slug), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
      keepalive: true,
      signal: AbortSignal.timeout(HOLD_TIMEOUT_MS),
    });
  } catch (error) {
    console.warn('[spaces/create] slug hold not released', error);
  } finally {
    heldHere.delete(slug);
  }
}
