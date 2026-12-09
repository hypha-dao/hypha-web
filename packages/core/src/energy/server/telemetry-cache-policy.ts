import type { EnergyTelemetryPeriod } from './telemetry-types';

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
