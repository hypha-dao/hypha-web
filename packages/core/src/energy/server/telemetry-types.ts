export type EnergyTelemetryPeriod =
  | '1d'
  | '7d'
  | '30d'
  | '90d'
  | '12w'
  | '12m'
  | '2m';

export type EnergyTelemetrySourceSeries = {
  meterId: number;
  label: string;
  valuesKwh: number[];
};

/** Raw per-meter consumption series; meter ids map to members on-chain (`getMember(...).deviceIds`). */
export type EnergyTelemetryMeterSeries = {
  meterId: number;
  valuesKwh: number[];
};

/** Which feed assembled this payload. Charts must not infer this from labels. */
export type EnergyTelemetryProvider = 'hypha-api' | 'azure';

export type EnergyTelemetryResponse = {
  enabled: boolean;
  configured: boolean;
  provider: EnergyTelemetryProvider;
  period: EnergyTelemetryPeriod;
  labels: string[];
  consumptionKwh: number[];
  /** Consumption broken down by individual meter, for per-member views. */
  consumptionByMeter: EnergyTelemetryMeterSeries[];
  productionBySource: EnergyTelemetrySourceSeries[];
  /**
   * Battery discharge, kept separate from solar generation so community
   * production totals are not double-counted. Empty when the feed has none.
   */
  batteryDischargeBySource: EnergyTelemetrySourceSeries[];
  /**
   * Member consumption from Hypha.API `/users/{userId}/metrics`
   * (`memberConsumption` / `hasMemberConsumption`). Absent when the request
   * was community-wide, the user could not be resolved, or consumption is
   * not measured. `consumptionByMeter` stays the community per-meter
   * breakdown (Azure, and future Hypha.API meter series).
   */
  memberConsumptionKwh?: number[];
  /**
   * Lowercased wallet that `memberConsumptionKwh` belongs to. Absent when no
   * member was resolved or no wallet is known for the resolved user.
   */
  memberScope?: string;
  /** Grid energy bought from the external grid per bucket (kWh). */
  gridImportKwh: number[];
  /** Surplus grid energy exported per bucket (kWh). */
  gridExportKwh: number[];
  totals: {
    producedKwh: number;
    consumedKwh: number;
    netKwh: number;
    gridImportedKwh: number;
    gridExportedKwh: number;
  };
  dataFrom: string | null;
  dataTo: string | null;
  communityId: number | null;
  /**
   * True when the period window was only partly loaded (fill hit a timeout or
   * budget). Must not be stored in the aggregate TTL / SWR caches — missing
   * days would look like real zeros until the next full fill.
   */
  partial?: boolean;
};

export const ENERGY_TELEMETRY_PERIODS: EnergyTelemetryPeriod[] = [
  '1d',
  '7d',
  '30d',
  '90d',
  '12w',
  '12m',
  '2m',
];

/**
 * Member-home figures only need this calendar month and the previous one.
 * `12m` filled ~366 UTC days on every uncached `/energy/home` request.
 */
export const MEMBER_ENERGY_HOME_TELEMETRY_PERIOD: EnergyTelemetryPeriod = '2m';

/**
 * Azure `interval_readings` fallback names (legacy demo meters). Hypha.API
 * Ponta payloads prefer `sourceName` from the metrics response.
 */
export const PRODUCTION_METER_LABELS: Record<number, string> = {
  9001: 'Solar park',
  9002: 'Battery 1',
  9003: 'Battery 2',
};

/** Ponta do Sol Hypha.API meters — used only when `sourceName` is absent. */
export const PONTA_PRODUCTION_METER_LABELS: Record<number, string> = {
  9001: 'Ponta do Sol School Solar',
  9002: 'Ponta Apartment Solar',
  9003: 'Ponta Community Battery',
};
