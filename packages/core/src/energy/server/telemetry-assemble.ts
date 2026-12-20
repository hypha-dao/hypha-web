import {
  ENERGY_TELEMETRY_PERIODS,
  PRODUCTION_METER_LABELS,
  type EnergyTelemetryMeterSeries,
  type EnergyTelemetryPeriod,
  type EnergyTelemetryResponse,
  type EnergyTelemetrySourceSeries,
} from './telemetry-types';

export type EnergyTelemetryAggregateRow = {
  bucket: string;
  kind: 'consumption' | 'production' | 'import' | 'export';
  meter_id: number;
  total_wh: string;
  /** Earliest `interval_start` in this bucket group (not the date_trunc key). */
  first_reading?: string | null;
  /** Latest `interval_start` in this bucket group (not the date_trunc key). */
  last_reading?: string | null;
};

export const ENERGY_TELEMETRY_PERIOD_CONFIG: Record<
  EnergyTelemetryPeriod,
  {
    points: number;
    unit: 'hour' | 'day' | 'week' | 'month';
    intervalSql: string;
  }
> = {
  '1d': { points: 24, unit: 'hour', intervalSql: "interval '1 day'" },
  '7d': { points: 7, unit: 'day', intervalSql: "interval '7 days'" },
  '30d': { points: 30, unit: 'day', intervalSql: "interval '30 days'" },
  '90d': { points: 90, unit: 'day', intervalSql: "interval '90 days'" },
  '12w': { points: 12, unit: 'week', intervalSql: "interval '12 weeks'" },
  '12m': { points: 12, unit: 'month', intervalSql: "interval '12 months'" },
  '2m': { points: 2, unit: 'month', intervalSql: "interval '2 months'" },
};

export function parseEnergyTelemetryPeriod(
  raw: string | null | undefined,
): EnergyTelemetryPeriod {
  if (raw && ENERGY_TELEMETRY_PERIODS.includes(raw as EnergyTelemetryPeriod)) {
    return raw as EnergyTelemetryPeriod;
  }
  return '30d';
}

function whToKwh(wh: number): number {
  return Math.round((wh / 1000) * 100) / 100;
}

export function buildEnergyTelemetryBucketKeys(
  period: EnergyTelemetryPeriod,
  dataTo: Date | null,
): { keys: string[]; labels: string[] } {
  const cfg = ENERGY_TELEMETRY_PERIOD_CONFIG[period];
  const end = dataTo ?? new Date();
  const keys: string[] = [];
  const labels: string[] = [];

  if (cfg.unit === 'hour') {
    const day = new Date(
      Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()),
    );
    // Do not paint future hours on "today" — stop at the current UTC hour.
    const lastHour =
      end.getUTCFullYear() === day.getUTCFullYear() &&
      end.getUTCMonth() === day.getUTCMonth() &&
      end.getUTCDate() === day.getUTCDate()
        ? end.getUTCHours()
        : cfg.points - 1;
    const hourCount = Math.min(cfg.points, lastHour + 1);
    for (let hour = 0; hour < hourCount; hour++) {
      const d = new Date(day);
      d.setUTCHours(hour);
      // ISO hour key; client formats for the device locale.
      const key = d.toISOString().slice(0, 13);
      keys.push(key);
      labels.push(key);
    }
    return { keys, labels };
  }

  if (cfg.unit === 'month') {
    for (let i = cfg.points - 1; i >= 0; i--) {
      const d = new Date(
        Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - i, 1),
      );
      // YYYY-MM — client formats for the device locale.
      const key = d.toISOString().slice(0, 7);
      keys.push(key);
      labels.push(key);
    }
    return { keys, labels };
  }

  if (cfg.unit === 'week') {
    const monday = new Date(end);
    monday.setUTCHours(0, 0, 0, 0);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    for (let i = cfg.points - 1; i >= 0; i--) {
      const d = new Date(monday);
      d.setUTCDate(monday.getUTCDate() - i * 7);
      const key = d.toISOString().slice(0, 10);
      keys.push(key);
      labels.push(key);
    }
    return { keys, labels };
  }

  for (let i = cfg.points - 1; i >= 0; i--) {
    const d = new Date(end);
    d.setUTCDate(end.getUTCDate() - i);
    d.setUTCHours(0, 0, 0, 0);
    const key = d.toISOString().slice(0, 10);
    keys.push(key);
    labels.push(key);
  }
  return { keys, labels };
}

function utcMondayKey(bucketIso: string): string {
  const d = new Date(bucketIso);
  if (Number.isNaN(d.getTime())) return bucketIso.slice(0, 10);
  const monday = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return monday.toISOString().slice(0, 10);
}

function hourKeyFromBucket(bucketIso: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2})/.exec(bucketIso);
  if (match) return `${match[1]}T${match[2]}`;
  const parsed = new Date(bucketIso);
  if (Number.isNaN(parsed.getTime())) return bucketIso.slice(0, 13);
  return parsed.toISOString().slice(0, 13);
}

function bucketKeyFromRow(
  bucketIso: string,
  unit: 'hour' | 'day' | 'week' | 'month',
): string {
  if (unit === 'hour') return hourKeyFromBucket(bucketIso);
  if (unit === 'month') return bucketIso.slice(0, 7);
  if (unit === 'week') return utcMondayKey(bucketIso);
  return bucketIso.slice(0, 10);
}

export function emptyEnergyTelemetryResponse(
  period: EnergyTelemetryPeriod,
  communityId: number | null,
  configured: boolean,
): EnergyTelemetryResponse {
  const { keys, labels } = buildEnergyTelemetryBucketKeys(period, null);
  return {
    enabled: false,
    configured,
    provider: 'azure',
    period,
    labels,
    consumptionKwh: keys.map(() => 0),
    consumptionByMeter: [],
    productionBySource: [],
    batteryDischargeBySource: [],
    gridImportKwh: keys.map(() => 0),
    gridExportKwh: keys.map(() => 0),
    totals: {
      producedKwh: 0,
      consumedKwh: 0,
      netKwh: 0,
      gridImportedKwh: 0,
      gridExportedKwh: 0,
    },
    dataFrom: null,
    dataTo: null,
    communityId,
  };
}

export function assembleEnergyTelemetry(input: {
  period: EnergyTelemetryPeriod;
  communityId: number;
  configured: boolean;
  rows: EnergyTelemetryAggregateRow[];
  sourceLabels?: Record<number, string>;
  /** Wall-clock end of the rolling chart window. Defaults to now. */
  now?: Date;
}): EnergyTelemetryResponse {
  const cfg = ENERGY_TELEMETRY_PERIOD_CONFIG[input.period];
  const now = input.now ?? new Date();
  if (input.rows.length === 0) {
    return {
      ...emptyEnergyTelemetryResponse(
        input.period,
        input.communityId,
        input.configured,
      ),
      enabled: input.configured,
    };
  }

  // Rolling window follows the clock, not the last reading. Anchoring to
  // maxT hid trailing empty days and made ingest lag look like the chart
  // "stopped" days ago.
  const { keys, labels } = buildEnergyTelemetryBucketKeys(input.period, now);
  const keyIndex = new Map(keys.map((key, index) => [key, index]));
  const inWindow = input.rows.filter((row) =>
    keyIndex.has(bucketKeyFromRow(row.bucket, cfg.unit)),
  );
  if (inWindow.length === 0) {
    return {
      ...emptyEnergyTelemetryResponse(
        input.period,
        input.communityId,
        input.configured,
      ),
      enabled: input.configured,
    };
  }

  let minT: Date | null = null;
  let maxT: Date | null = null;
  for (const row of inWindow) {
    const from = new Date(row.first_reading ?? row.bucket);
    const to = new Date(row.last_reading ?? row.bucket);
    if (!Number.isNaN(from.getTime()) && (!minT || from < minT)) minT = from;
    if (!Number.isNaN(to.getTime()) && (!maxT || to > maxT)) maxT = to;
  }
  const consumptionWh = keys.map(() => 0);
  const gridImportWh = keys.map(() => 0);
  const gridExportWh = keys.map(() => 0);
  const productionByMeter = new Map<number, number[]>();
  const consumptionByMeterWh = new Map<number, number[]>();

  for (const row of inWindow) {
    const key = bucketKeyFromRow(row.bucket, cfg.unit);
    const idx = keyIndex.get(key);
    if (idx === undefined) continue;

    const wh = Number(row.total_wh);
    if (row.kind === 'consumption') {
      consumptionWh[idx] = (consumptionWh[idx] ?? 0) + wh;
      const series =
        consumptionByMeterWh.get(row.meter_id) ?? keys.map(() => 0);
      series[idx] = (series[idx] ?? 0) + wh;
      consumptionByMeterWh.set(row.meter_id, series);
    } else if (row.kind === 'production') {
      const series = productionByMeter.get(row.meter_id) ?? keys.map(() => 0);
      series[idx] = (series[idx] ?? 0) + wh;
      productionByMeter.set(row.meter_id, series);
    } else if (row.kind === 'import') {
      gridImportWh[idx] = (gridImportWh[idx] ?? 0) + wh;
    } else if (row.kind === 'export') {
      gridExportWh[idx] = (gridExportWh[idx] ?? 0) + wh;
    }
  }

  for (let i = 0; i < keys.length; i++) {
    if (gridImportWh[i]! > 0 || gridExportWh[i]! > 0) continue;

    let producedWh = 0;
    for (const values of productionByMeter.values()) {
      producedWh += values[i] ?? 0;
    }
    const consumedWh = consumptionWh[i] ?? 0;
    if (consumedWh === 0 && producedWh === 0) continue;

    if (consumedWh > producedWh) {
      gridImportWh[i] = consumedWh - producedWh;
    } else if (producedWh > consumedWh) {
      gridExportWh[i] = producedWh - consumedWh;
    }
  }

  const productionBySource: EnergyTelemetrySourceSeries[] = [
    ...productionByMeter.entries(),
  ]
    .sort(([a], [b]) => a - b)
    .map(([meterId, valuesWh]) => ({
      meterId,
      label:
        input.sourceLabels?.[meterId] ??
        PRODUCTION_METER_LABELS[meterId] ??
        `Source ${meterId}`,
      valuesKwh: valuesWh.map((wh) => whToKwh(wh)),
    }));

  const consumptionByMeter: EnergyTelemetryMeterSeries[] = [
    ...consumptionByMeterWh.entries(),
  ]
    .sort(([a], [b]) => a - b)
    .map(([meterId, valuesWh]) => ({
      meterId,
      valuesKwh: valuesWh.map((wh) => whToKwh(wh)),
    }));

  const consumptionKwh = consumptionWh.map((wh) => whToKwh(wh));
  const gridImportKwh = gridImportWh.map((wh) => whToKwh(wh));
  const gridExportKwh = gridExportWh.map((wh) => whToKwh(wh));
  const producedKwh = productionBySource.reduce(
    (acc, series) => acc + series.valuesKwh.reduce((a, b) => a + b, 0),
    0,
  );
  const consumedKwh = consumptionKwh.reduce((a, b) => a + b, 0);
  const gridImportedKwh = gridImportKwh.reduce((a, b) => a + b, 0);
  const gridExportedKwh = gridExportKwh.reduce((a, b) => a + b, 0);

  return {
    enabled: true,
    configured: input.configured,
    provider: 'azure',
    period: input.period,
    labels,
    consumptionKwh,
    consumptionByMeter,
    productionBySource,
    batteryDischargeBySource: [],
    gridImportKwh,
    gridExportKwh,
    totals: {
      producedKwh: Math.round(producedKwh * 100) / 100,
      consumedKwh: Math.round(consumedKwh * 100) / 100,
      netKwh: Math.round((producedKwh - consumedKwh) * 100) / 100,
      gridImportedKwh: Math.round(gridImportedKwh * 100) / 100,
      gridExportedKwh: Math.round(gridExportedKwh * 100) / 100,
    },
    dataFrom: minT?.toISOString() ?? null,
    dataTo: maxT?.toISOString() ?? null,
    communityId: input.communityId,
  };
}
