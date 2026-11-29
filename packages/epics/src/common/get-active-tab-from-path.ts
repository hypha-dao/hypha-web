// path: /[lang]/dho/[id]/{activeTab}/what/ever?path=afterActiveTab
export function getActiveTabFromPath(pathname: string) {
  // Match the pattern /[lang]/dho/[id]/{activeTab}/ to extract activeTab
  const match = pathname.match(/\/[^/]+\/dho\/[^/]+\/([^/]+)/);

  // Return the matched tab name or default to overview (bare `/dho/[slug]` URLs).
  // Compass is served at /compass (and legacy /purpose, /north-star, /context).
  // The screen key stays `context`.
  const segment = match?.[1] || 'overview';
  if (
    segment === 'compass' ||
    segment === 'purpose' ||
    segment === 'north-star' ||
    segment === 'context'
  ) {
    return 'context';
  }
  return segment;
}

/** True for `/dho/{slug}/energy` even without a locale prefix. */
export function isEnergyTabPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return /\/dho\/[^/]+\/energy(?:\/|$)/.test(pathname);
}

/**
 * @deprecated Prefer {@link getActiveTabFromPath}; Coherence tab visibility is gated by
 * {@link getEnableCoherence}. Space Memory uses {@link getEnableSpaceMemory}.
 */
export function getEffectiveDhoTab(
  pathname: string,
  _options?: { coherenceEnabled: boolean },
): string {
  return getActiveTabFromPath(pathname);
}
