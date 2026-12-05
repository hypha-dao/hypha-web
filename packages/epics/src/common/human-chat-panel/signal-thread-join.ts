/**
 * Whether the coherence panel is opening a signal's own thread rather than a
 * space channel. A signal thread must never fall back to the space room when
 * its room id is still unknown; it gets its own room instead.
 */
export function isSignalThreadJoin({
  coherenceSlug,
  spaceSlug,
  isPublic,
}: {
  coherenceSlug: string | null | undefined;
  spaceSlug: string | null | undefined;
  isPublic: boolean;
}): boolean {
  if (isPublic) return false;
  const slug = coherenceSlug?.trim() ?? '';
  if (!slug) return false;
  // A freshly created space room reopens with the space slug as its slug.
  return slug !== (spaceSlug?.trim() ?? '');
}

/**
 * Whether a call from the open thread is a signal call. A quest discussion has a slug too, but it
 * is not a signal: it calls in its own room like any other channel (#2837).
 */
export function isSignalCallThread({
  coherenceSlug,
  spaceSlug,
  isPublic,
  channel,
}: {
  coherenceSlug: string | null | undefined;
  spaceSlug: string | null | undefined;
  isPublic: boolean;
  channel: string | null | undefined;
}): boolean {
  if (channel && channel !== 'signal') return false;
  return isSignalThreadJoin({ coherenceSlug, spaceSlug, isPublic });
}
