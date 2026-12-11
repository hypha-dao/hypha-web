/**
 * Slug of the signal whose own page `pathname` is, or null elsewhere.
 * Matches `/<lang>/dho/<space>/coherence/signal/<slug>`.
 */
export function signalPageSlugFromPath(
  pathname: string | null | undefined,
): string | null {
  const match = /^\/[^/]+\/dho\/[^/]+\/coherence\/signal\/([^/?#]+)\/?$/.exec(
    pathname ?? '',
  );
  const raw = match?.[1];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
