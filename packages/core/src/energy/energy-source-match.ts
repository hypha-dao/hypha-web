/**
 * Match Hypha.API production / battery series to space `sources[]` metadata
 * by display name — never by hardcoded bytes32 source ids.
 */

const GENERIC_TOKENS = new Set([
  'the',
  'and',
  'of',
  'da',
  'de',
  'do',
  'a',
  'e',
  'or',
  'for',
  'to',
  'sol',
  'ponta',
  'energy',
  'source',
  'kwh',
  'solar',
  'community',
]);

const TOKEN_ALIASES: Record<string, string> = {
  apt: 'apartment',
  apartments: 'apartment',
  pv: 'solar',
  bat: 'battery',
  batteries: 'battery',
};

export function normalizeEnergySourceName(value: string): string {
  return value.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function tokensOf(value: string): string[] {
  return normalizeEnergySourceName(value)
    .split(' ')
    .map((token) => TOKEN_ALIASES[token] ?? token)
    .filter((token) => token.length >= 2);
}

function distinctiveTokens(tokens: string[]): Set<string> {
  return new Set(tokens.filter((token) => !GENERIC_TOKENS.has(token)));
}

export type EnergySourceMatchMeta = {
  sourceId: string;
  sourceLabel: string;
  sourceDisplayName?: string;
  sourceType?: string;
};

/** Battery sources are discharge, not new generation — excluded from You produce. */
export function isBatteryEnergySource(source: EnergySourceMatchMeta): boolean {
  const type = source.sourceType?.trim().toUpperCase();
  if (type === 'BATTERY') return true;
  if (type === 'SOLAR') return false;
  const text = `${source.sourceDisplayName ?? ''} ${source.sourceLabel}`
    .trim()
    .toLowerCase();
  return text.includes('battery');
}

function namesOf(source: EnergySourceMatchMeta): string[] {
  return [source.sourceDisplayName, source.sourceLabel].filter(
    (name): name is string => Boolean(name && name.trim()),
  );
}

/**
 * True when a telemetry series label (API `sourceName`) refers to this
 * on-chain / space source. Exact normalized names win; otherwise a unique
 * distinctive-token overlap (school vs apartment vs battery).
 */
export function energySourceNamesMatch(
  seriesLabel: string | undefined,
  source: EnergySourceMatchMeta,
): boolean {
  return scoreEnergySourceMatch(seriesLabel, source) > 0;
}

export function scoreEnergySourceMatch(
  seriesLabel: string | undefined,
  source: EnergySourceMatchMeta,
): number {
  const label = seriesLabel?.trim();
  if (!label) return 0;
  const normalizedLabel = normalizeEnergySourceName(label);
  if (!normalizedLabel) return 0;

  const names = namesOf(source)
    .map((name) => normalizeEnergySourceName(name))
    .filter((name) => name.length > 0);
  // Exact matches must win over a substring on an earlier alias (e.g. display
  // name "Solar" vs label "Ponta Apartment Solar"), or two sources both score
  // 80 and `matchEnergySourceByName` returns a tie.
  for (const normalizedName of names) {
    if (normalizedName === normalizedLabel) return 100;
  }
  for (const normalizedName of names) {
    if (
      normalizedName.length >= 4 &&
      (normalizedLabel.includes(normalizedName) ||
        normalizedName.includes(normalizedLabel))
    ) {
      return 80;
    }
  }

  const labelTokens = tokensOf(label);
  const labelDistinct = distinctiveTokens(labelTokens);
  if (labelDistinct.size === 0) return 0;

  let best = 0;
  for (const name of namesOf(source)) {
    const nameTokens = tokensOf(name);
    const nameDistinct = distinctiveTokens(nameTokens);
    let distinctive = 0;
    for (const token of labelDistinct) {
      if (nameDistinct.has(token)) distinctive += 1;
    }
    if (distinctive === 0) continue;
    let overlap = 0;
    const nameSet = new Set(nameTokens);
    for (const token of labelTokens) {
      if (nameSet.has(token)) overlap += 1;
    }
    best = Math.max(best, 10 * distinctive + overlap);
  }
  return best;
}

/**
 * Pick the unique best-matching space source for a telemetry series label.
 * Returns null when no source matches or two sources tie.
 */
export function matchEnergySourceByName<T extends EnergySourceMatchMeta>(
  seriesLabel: string | undefined,
  sources: readonly T[],
): T | null {
  if (!seriesLabel?.trim() || sources.length === 0) return null;
  let best: T | null = null;
  let bestScore = 0;
  let tied = false;
  for (const source of sources) {
    const score = scoreEnergySourceMatch(seriesLabel, source);
    if (score <= 0) continue;
    if (score > bestScore) {
      best = source;
      bestScore = score;
      tied = false;
    } else if (score === bestScore) {
      tied = true;
    }
  }
  return tied ? null : best;
}
