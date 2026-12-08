import type { EnergyTelemetryPeriod } from './telemetry-types';

type TelemetryCacheShape = {
  enabled: boolean;
  period: EnergyTelemetryPeriod | string;
  dataTo: string | null;
};

/**
 * Meter ingest can lag about a day. A payload whose newest reading is older
 * than that is treated as unusable cache — usually a poisoned SWR entry from
 * a failed background refresh — so the route reloads instead of painting a
 * chart that ends days ago.
 */
export function isEnergyTelemetryCacheUsable(
  telemetry: TelemetryCacheShape,
  now = new Date(),
): boolean {
  if (!telemetry.enabled || !telemetry.dataTo) return true;
  const dataTo = new Date(telemetry.dataTo);
  if (Number.isNaN(dataTo.getTime())) return false;

  const todayUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const dataToUtc = Date.UTC(
    dataTo.getUTCFullYear(),
    dataTo.getUTCMonth(),
    dataTo.getUTCDate(),
  );
  const daysBehind = Math.floor((todayUtc - dataToUtc) / 86_400_000);

  if (telemetry.period === '1d') return daysBehind <= 0;
  return daysBehind <= 1;
}
