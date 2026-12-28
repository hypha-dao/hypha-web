import type { EnergyTelemetryPeriod } from './telemetry-types';
import { isRecentTelemetryUtcDay } from './telemetry-window';

/** Keep assembled period payloads for the same freshness window as the route. */
export const ENERGY_TELEMETRY_CACHE_TTL_MS = 5 * 60_000;
/** `max(interval_start)` is 30s+ on large communities; share one result. */
export const ENERGY_TELEMETRY_LATEST_TTL_MS = 5 * 60_000;
/** Today / yesterday may still receive delayed readings. */
export const ENERGY_TELEMETRY_RECENT_DAY_TTL_MS = 10 * 60_000;
/** Completed UTC days older than yesterday are immutable for this ingest. */
export const ENERGY_TELEMETRY_HISTORICAL_DAY_TTL_MS = 12 * 60 * 60_000;
/** Cap process memory when many communities share the day cache. */
export const ENERGY_TELEMETRY_DAY_CACHE_MAX_SIZE = 2048;
/**
 * Assembled period payloads, including per-member Hypha.API keys. Same cap as
 * the day cache so member-scoped entries cannot grow without bound.
 */
export const ENERGY_TELEMETRY_CACHE_MAX_SIZE =
  ENERGY_TELEMETRY_DAY_CACHE_MAX_SIZE;

/** Shared runtime-cache policy used by space telemetry and energy/home. */
export const ENERGY_TELEMETRY_SWR_FRESH_MS = 5 * 60_000;
export const ENERGY_TELEMETRY_SWR_MAX_STALE_MS = 24 * 60 * 60_000;
export const ENERGY_TELEMETRY_SWR_TTL_SECONDS = 7 * 24 * 60 * 60;
/**
 * Bumped when Hypha.API communities are discovered from
 * `GET /v1/communities` instead of a hardcoded factory map, so a community
 * that later links in Hypha.API does not keep serving a stale empty Azure
 * payload.
 */
export const ENERGY_TELEMETRY_SWR_KEY_VERSION = 'v10';

function memberScopeKey(
  member?: string | null,
  deviceIds?: readonly number[] | null,
): string | undefined {
  const scoped = member?.trim().toLowerCase();
  const devices = deviceIds
    ?.filter((id) => Number.isInteger(id) && id > 0)
    .sort((left, right) => left - right)
    .filter((id, index, list) => list.indexOf(id) === index)
    .join(',');
  if (!scoped && !devices) return undefined;
  const parts = [
    scoped ? `m:${scoped}` : undefined,
    devices ? `d:${devices}` : undefined,
  ].filter((part): part is string => Boolean(part));
  return parts.join(':');
}

export function energyTelemetrySwrCacheKey(
  communityId: number,
  period: string,
  member?: string | null,
  deviceIds?: readonly number[] | null,
  hyphaApiCommunityId?: number | null,
): string {
  const provider =
    hyphaApiCommunityId == null ? 'azure' : `hypha-api:${hyphaApiCommunityId}`;
  const base = `energy-telemetry:${ENERGY_TELEMETRY_SWR_KEY_VERSION}:${communityId}:${period}:${provider}`;
  const scoped = memberScopeKey(member, deviceIds);
  return scoped ? `${base}:${scoped}` : base;
}

export function telemetryDayTtlMs(dayKey: string, now = new Date()): number {
  return isRecentTelemetryUtcDay(dayKey, now)
    ? ENERGY_TELEMETRY_RECENT_DAY_TTL_MS
    : ENERGY_TELEMETRY_HISTORICAL_DAY_TTL_MS;
}

type TelemetryCacheShape = {
  enabled: boolean;
  period: EnergyTelemetryPeriod | string;
  dataTo: string | null;
};

/**
 * Whether a stored telemetry payload may be served from cache.
 *
 * Important: do **not** reject on reading lag. Meters can trail the wall
 * clock by days; treating that as poison forced a cold Azure aggregate on
 * every request, which timed out and left the UI on example charts.
 * Freshness is enforced by cache age (`maxStaleMs` / `freshMs`) instead.
 */
export function isEnergyTelemetryCacheUsable(
  telemetry: TelemetryCacheShape,
  _now = new Date(),
): boolean {
  if (!telemetry.enabled || !telemetry.dataTo) return true;
  return !Number.isNaN(new Date(telemetry.dataTo).getTime());
}
