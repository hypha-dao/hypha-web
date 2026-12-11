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

/**
 * Slug of the open thread when it is known to be a signal's: tagged as one, or
 * untagged with the signal's own page as its item link. Quest, proposal and
 * other threads give null, so no call link points at a signal page that does
 * not exist.
 */
export function openSignalThreadSlug(thread: {
  inCoherenceMode: boolean;
  slug: string | null | undefined;
  channel: string | null | undefined;
  itemHref: string | null | undefined;
}): string | null {
  const slug = thread.slug?.trim();
  if (!thread.inCoherenceMode || !slug) return null;
  if (thread.channel === 'signal') return slug;
  if (!thread.channel && signalPageSlugFromPath(thread.itemHref) === slug) {
    return slug;
  }
  return null;
}
