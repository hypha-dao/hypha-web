// path: /[lang]/dho/[id]/{activeTab}/what/ever?path=afterActiveTab
export function getActiveTabFromPath(pathname: string) {
  // Match the pattern /[lang]/dho/[id]/{activeTab}/ to extract activeTab
  const match = pathname.match(/\/[^/]+\/dho\/[^/]+\/([^/]+)/);

  // Return the matched tab name or default to overview (bare `/dho/[slug]` URLs).
  // Purpose is served at /purpose (and legacy /north-star, /context). The screen
  // key stays `context`. Compass is served at /compass (legacy /coherence);
  // the screen key stays `coherence`.
  const segment = match?.[1] || 'overview';
  if (
    segment === 'purpose' ||
    segment === 'north-star' ||
    segment === 'context'
  ) {
    return 'context';
  }
  if (segment === 'compass' || segment === 'coherence') {
    return 'coherence';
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
