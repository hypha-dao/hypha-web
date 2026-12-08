import type { CoherenceOverviewType } from '@hypha-platform/core/client';
import { COHERENCE_OVERVIEW_TYPES } from '@hypha-platform/core/client';

/** Per-space feed filters for this browser until the member clears them. */
export const SIGNAL_FEED_FILTERS_STORAGE_KEY = 'hypha.coherenceFeedFilters';

export type StoredSignalFeedFilters = {
  personIds: number[];
  types: CoherenceOverviewType[];
  domains: string[];
};

const EMPTY: StoredSignalFeedFilters = {
  personIds: [],
  types: [],
  domains: [],
};

function storageKey(spaceSlug: string): string {
  return `${SIGNAL_FEED_FILTERS_STORAGE_KEY}:${spaceSlug.trim()}`;
}

function parsePersonIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const ids: number[] = [];
  for (const part of raw) {
    const id = typeof part === 'number' ? part : Number(part);
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

function parseTypes(raw: unknown): CoherenceOverviewType[] {
  if (!Array.isArray(raw)) return [];
  const allowed = new Set<string>(COHERENCE_OVERVIEW_TYPES);
  const seen = new Set<string>();
  const types: CoherenceOverviewType[] = [];
  for (const part of raw) {
    if (typeof part !== 'string') continue;
    const value = part.trim();
    if (!allowed.has(value) || seen.has(value)) continue;
    seen.add(value);
    types.push(value as CoherenceOverviewType);
  }
  return types;
}

function parseDomains(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const slugs: string[] = [];
  for (const part of raw) {
    if (typeof part !== 'string') continue;
    const slug = part.trim();
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    slugs.push(slug);
  }
  return slugs;
}

export function readStoredSignalFeedFilters(
  spaceSlug: string,
): StoredSignalFeedFilters {
  if (typeof window === 'undefined' || !spaceSlug.trim()) return EMPTY;
  try {
    const raw = window.localStorage.getItem(storageKey(spaceSlug));
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return EMPTY;
    const record = parsed as Record<string, unknown>;
    return {
      personIds: parsePersonIds(record.personIds),
      types: parseTypes(record.types),
      domains: parseDomains(record.domains),
    };
  } catch {
    return EMPTY;
  }
}

export function writeStoredSignalFeedFilters(
  spaceSlug: string,
  filters: StoredSignalFeedFilters,
): void {
  if (typeof window === 'undefined' || !spaceSlug.trim()) return;
  try {
    const next: StoredSignalFeedFilters = {
      personIds: parsePersonIds(filters.personIds),
      types: parseTypes(filters.types),
      domains: parseDomains(filters.domains),
    };
    if (
      next.personIds.length === 0 &&
      next.types.length === 0 &&
      next.domains.length === 0
    ) {
      window.localStorage.removeItem(storageKey(spaceSlug));
      return;
    }
    window.localStorage.setItem(storageKey(spaceSlug), JSON.stringify(next));
  } catch {
    // ignore quota / privacy mode
  }
}

export function clearStoredSignalFeedFilters(spaceSlug: string): void {
  writeStoredSignalFeedFilters(spaceSlug, EMPTY);
}
