/**
 * Map Hypha.API community metrics onto the space-energy telemetry payload.
 *
 * Communities listed by `GET /v1/communities` with a `factoryCommunityId` are
 * served from
 * `GET /v1/communities/{id}/metrics?period=day|7d|30d|90d|12w|12m` instead of
 * Azure `accounting.interval_readings`. Hypha.API community ids can differ
 * from the on-chain factory id — Netherlands-001 is factory 9 and Hypha.API
 * 6. Factory community 6 is a different Azure-backed community and is not
 * routed here: never pass an unmapped factory id as a Hypha.API path id.
 * Rolling windows match the chart tabs (`1d` stays hourly `day`). Per-source
 * solar is `productionBySource`; battery discharge is
 * `batteryDischargeBySource` and is never folded into solar.
 * Community-wide `consumptionByMeter` is still optional — keep the existing
 * placeholder when it is absent. Per-member consumption comes from
 * `GET /v1/communities/{id}/users/{userId}/metrics` (`memberConsumption` /
 * `hasMemberConsumption` / `consumptionStatus`), not from community
 * `?member=` which currently returns zeros.
 */

import { emptyEnergyTelemetryResponse } from './server/telemetry-assemble';
import {
  PONTA_PRODUCTION_METER_LABELS,
  PRODUCTION_METER_LABELS,
} from './server/telemetry-types';
import type {
  EnergyTelemetryMeterSeries,
  EnergyTelemetryPeriod,
  EnergyTelemetryResponse,
  EnergyTelemetrySourceSeries,
} from './server/telemetry-types';

/** On-chain / Azure `community_id` for Ponta do Sol. */
export const HYPHA_ENERGY_METRICS_COMMUNITY_ID = 2;

/** On-chain / Azure `community_id` for Netherlands-001. */
export const NETHERLANDS_001_FACTORY_COMMUNITY_ID = 9;

/**
 * Hypha.API `/v1/communities/{id}` for Netherlands-001 (`id: 6` with
 * `factoryCommunityId: 9`). Requests for factory 9 must use this id; factory
 * 6 stays on Azure.
 */
export const NETHERLANDS_001_HYPHA_API_COMMUNITY_ID = 6;

/**
 * Last-resort factory `community_id` → Hypha.API path id when
 * `GET /v1/communities` has never succeeded. Production routing uses the
 * live catalog; unmapped factory ids stay on Azure `interval_readings`.
 */
export const HYPHA_API_COMMUNITY_BASELINE: ReadonlyMap<number, number> =
  new Map([
    [HYPHA_ENERGY_METRICS_COMMUNITY_ID, HYPHA_ENERGY_METRICS_COMMUNITY_ID],
    [
      NETHERLANDS_001_FACTORY_COMMUNITY_ID,
      NETHERLANDS_001_HYPHA_API_COMMUNITY_ID,
    ],
  ]);

export const HYPHA_ENERGY_METRICS_PERIODS = [
  'day',
  '7d',
  '30d',
  '90d',
  '12w',
  '12m',
] as const;

export type HyphaEnergyMetricsPeriod =
  (typeof HYPHA_ENERGY_METRICS_PERIODS)[number];

/** EMS / Hypha.API factory ids are non-negative integers, including `0`. */
export function isEnergyFactoryCommunityId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readCommunityId(value: unknown): number | undefined {
  return isEnergyFactoryCommunityId(value) ? value : undefined;
}

function communityListFrom(body: unknown): unknown[] | null {
  if (Array.isArray(body)) return body;
  const root = asRecord(body);
  if (!root) return null;
  const nested = root.data ?? root.communities;
  return Array.isArray(nested) ? nested : null;
}

/** True when the body is a community list (including a valid empty catalog). */
export function isHyphaApiCommunityCatalogBody(body: unknown): boolean {
  return communityListFrom(body) !== null;
}

/**
 * Build `factoryCommunityId → Hypha.API id` from `GET /v1/communities`.
 * Entries without a linked factory id are skipped. Conflicting duplicates
 * (same factory id, different API ids) are dropped so we never guess.
 * Returns `null` when the body is not a community list, so a valid empty
 * catalog (`[]`) is distinct from a malformed payload.
 */
export function parseHyphaApiCommunityMap(
  body: unknown,
): Map<number, number> | null {
  const list = communityListFrom(body);
  if (!list) return null;

  const mapped = new Map<number, number>();

  const conflicts = new Set<number>();
  for (const item of list) {
    const record = asRecord(item);
    if (!record) continue;
    const apiCommunityId = readCommunityId(record.id);
    const factoryCommunityId = readCommunityId(
      record.factoryCommunityId ?? record.factory_community_id,
    );
    if (apiCommunityId === undefined || factoryCommunityId === undefined) {
      continue;
    }
    if (conflicts.has(factoryCommunityId)) continue;
    const existing = mapped.get(factoryCommunityId);
    if (existing === undefined) {
      mapped.set(factoryCommunityId, apiCommunityId);
      continue;
    }
    if (existing !== apiCommunityId) {
      mapped.delete(factoryCommunityId);
      conflicts.add(factoryCommunityId);
    }
  }
  return mapped;
}

/** Hypha.API path id for a factory `community_id`, if the catalog lists it. */
export function hyphaApiCommunityId(
  factoryCommunityId: number,
  communityByFactoryId: ReadonlyMap<
    number,
    number
  > = HYPHA_API_COMMUNITY_BASELINE,
): number | undefined {
  if (!isEnergyFactoryCommunityId(factoryCommunityId)) return undefined;
  return communityByFactoryId.get(factoryCommunityId);
}

export function usesHyphaEnergyMetricsApi(
  communityId: number,
  communityByFactoryId: ReadonlyMap<
    number,
    number
  > = HYPHA_API_COMMUNITY_BASELINE,
): boolean {
  return hyphaApiCommunityId(communityId, communityByFactoryId) !== undefined;
}

/**
 * Chart periods the metrics endpoint can serve.
 *
 * - `1d` → `day` (hourly points for today UTC)
 * - `7d` / `30d` / `90d` / `12w` / `12m` map 1:1 onto rolling windows
 * - `2m` (member-home this/last month) uses rolling `12m` and keeps the last two
 */
export function telemetryPeriodToHyphaMetricsPeriod(
  period: EnergyTelemetryPeriod,
): HyphaEnergyMetricsPeriod | null {
  if (period === '1d') return 'day';
  if (period === '7d') return '7d';
  if (period === '30d') return '30d';
  if (period === '90d') return '90d';
  if (period === '12w') return '12w';
  if (period === '12m' || period === '2m') return '12m';
  return null;
}

function unwrapPayload(body: unknown): Record<string, unknown> | null {
  const root = asRecord(body);
  if (!root) return null;
  return asRecord(root.data) ?? root;
}

function readNumber(
  record: Record<string, unknown>,
  ...keys: string[]
): number | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

function roundKwh(value: number): number {
  return Math.round(value * 100) / 100;
}

function kwhFrom(
  record: Record<string, unknown>,
  kwhKeys: string[],
  whKeys: string[],
): number {
  return kwhFromOptional(record, kwhKeys, whKeys) ?? 0;
}

function kwhFromOptional(
  record: Record<string, unknown>,
  kwhKeys: string[],
  whKeys: string[],
): number | null {
  const kwh = readNumber(record, ...kwhKeys);
  if (kwh !== undefined) return roundKwh(kwh);
  const wh = readNumber(record, ...whKeys);
  if (wh !== undefined) return roundKwh(wh / 1000);
  return null;
}

function parsePointDate(raw: unknown): Date | null {
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const value = raw.trim();
  if (/^\d{4}-\d{2}$/.test(value)) {
    const date = new Date(`${value}-01T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function pointDate(record: Record<string, unknown>): Date | null {
  return parsePointDate(
    record.bucketStart ??
      record.bucket_start ??
      record.date ??
      record.timestamp ??
      record.time ??
      record.bucket ??
      record.period_start ??
      record.periodStart ??
      record.month ??
      record.day,
  );
}

function labelForDate(date: Date, period: EnergyTelemetryPeriod): string {
  if (isMonthlyPeriod(period)) return date.toISOString().slice(0, 7);
  if (period === '1d') return date.toISOString().slice(0, 13);
  return date.toISOString().slice(0, 10);
}

function isMonthlyPeriod(period: EnergyTelemetryPeriod): boolean {
  return period === '12m' || period === '2m';
}

type SourceBucket = { label?: string; kwh: number };

type ChartPoint = {
  date: Date;
  label: string;
  productionKwh: number;
  consumptionKwh: number;
  gridImportKwh: number;
  gridExportKwh: number;
  productionBySource: Map<number, SourceBucket>;
  batteryDischargeBySource: Map<number, SourceBucket>;
  consumptionByMeter: Map<number, number>;
  memberConsumptionKwh: number | null;
};

function readSeriesList(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => asRecord(item))
    .filter((item): item is Record<string, unknown> => item !== null);
}

function meterIdOf(record: Record<string, unknown>): number | undefined {
  const id = readNumber(record, 'meter_id', 'meterId', 'id', 'source_id');
  if (id === undefined || !Number.isFinite(id)) return undefined;
  return id;
}

function sourceNameOf(record: Record<string, unknown>): string | undefined {
  for (const key of ['sourceName', 'source_name', 'name', 'label']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

type KeyedSourceSeries = {
  meterId: number;
  label?: string;
  byLabel: Map<string, number>;
  totalKwh: number;
  /** API `totalKwh` for the full period; null when only chart buckets exist. */
  declaredTotalKwh: number | null;
};

function parseKeyedSourceSeries(
  value: unknown,
  period: EnergyTelemetryPeriod,
): KeyedSourceSeries[] {
  const mapped = new Map<number, KeyedSourceSeries>();
  for (const item of readSeriesList(value)) {
    const meterId = meterIdOf(item);
    if (meterId === undefined) continue;
    const label = sourceNameOf(item);
    const existing = mapped.get(meterId) ?? {
      meterId,
      label,
      byLabel: new Map<string, number>(),
      totalKwh: 0,
      declaredTotalKwh: null,
    };
    existing.label = label ?? existing.label;
    const series = readSeriesList(item.series ?? item.points ?? item.values);
    for (const point of series) {
      const date = pointDate(point);
      if (!date) continue;
      const kwh = kwhFrom(
        point,
        ['kwh', 'kWh', 'production', 'produced', 'value', 'valuesKwh'],
        ['wh', 'energy_wh', 'energyWh', 'total_wh'],
      );
      const key = labelForDate(date, period);
      existing.byLabel.set(
        key,
        roundKwh((existing.byLabel.get(key) ?? 0) + kwh),
      );
    }
    const declaredTotal = kwhFromOptional(
      item,
      [
        'totalKwh',
        'total_kwh',
        'kwh',
        'kWh',
        'production',
        'produced',
        'value',
      ],
      ['wh', 'energy_wh', 'energyWh', 'total_wh'],
    );
    if (declaredTotal != null) {
      existing.totalKwh = declaredTotal;
      existing.declaredTotalKwh = declaredTotal;
    }
    mapped.set(meterId, existing);
  }
  for (const series of mapped.values()) {
    if (series.totalKwh === 0 && series.byLabel.size > 0) {
      series.totalKwh = roundKwh(
        [...series.byLabel.values()].reduce((sum, value) => sum + value, 0),
      );
    }
  }
  return [...mapped.values()].sort(
    (left, right) => left.meterId - right.meterId,
  );
}

function overlayKeyedSources(
  points: ChartPoint[],
  series: KeyedSourceSeries[],
  field: 'productionBySource' | 'batteryDischargeBySource',
) {
  if (series.length === 0) return;
  for (const point of points) {
    for (const source of series) {
      const kwh = source.byLabel.get(point.label);
      if (kwh === undefined) continue;
      const previous = point[field].get(source.meterId);
      point[field].set(source.meterId, {
        label: source.label ?? previous?.label,
        kwh,
      });
    }
  }
}

function pointsFromKeyedSources(
  series: KeyedSourceSeries[],
  period: EnergyTelemetryPeriod,
): ChartPoint[] {
  const byLabel = new Map<string, ChartPoint>();
  for (const source of series) {
    for (const [label, kwh] of source.byLabel) {
      const date = parsePointDate(
        period === '1d' && /^\d{4}-\d{2}-\d{2}T\d{2}$/.test(label)
          ? `${label}:00:00.000Z`
          : label,
      );
      if (!date) continue;
      const existing = byLabel.get(label) ?? emptyChartPoint(date, label);
      existing.productionBySource.set(source.meterId, {
        label: source.label,
        kwh,
      });
      existing.productionKwh = roundKwh(
        [...existing.productionBySource.values()].reduce(
          (sum, row) => sum + row.kwh,
          0,
        ),
      );
      byLabel.set(label, existing);
    }
  }
  return [...byLabel.values()].sort(
    (left, right) => left.date.getTime() - right.date.getTime(),
  );
}

function emptyChartPoint(date: Date, label: string): ChartPoint {
  return {
    date,
    label,
    productionKwh: 0,
    consumptionKwh: 0,
    gridImportKwh: 0,
    gridExportKwh: 0,
    productionBySource: new Map(),
    batteryDischargeBySource: new Map(),
    consumptionByMeter: new Map(),
    memberConsumptionKwh: null,
  };
}

function mapNamedSeries(
  value: unknown,
): Map<number, { label?: string; kwh: number }> {
  const mapped = new Map<number, { label?: string; kwh: number }>();
  for (const item of readSeriesList(value)) {
    const meterId = meterIdOf(item);
    if (meterId === undefined) continue;
    const label = sourceNameOf(item);
    const kwh = kwhFrom(
      item,
      ['kwh', 'kWh', 'production', 'produced', 'value', 'valuesKwh'],
      ['wh', 'energy_wh', 'energyWh', 'total_wh'],
    );
    const previous = mapped.get(meterId);
    mapped.set(meterId, {
      label: label ?? previous?.label,
      kwh: roundKwh((previous?.kwh ?? 0) + kwh),
    });
  }
  return mapped;
}

function readKwhBlock(
  payload: Record<string, unknown>,
): Record<string, unknown> | null {
  return (
    asRecord(payload.collectiveSummary) ??
    asRecord(payload.collective_summary) ??
    asRecord(payload.kWh) ??
    asRecord(payload.kwh) ??
    asRecord(payload.KWh) ??
    asRecord(payload.totals) ??
    null
  );
}

function totalsFromKwhBlock(block: Record<string, unknown> | null): {
  producedKwh: number;
  consumedKwh: number;
  gridImportedKwh: number;
  gridExportedKwh: number;
} | null {
  if (!block) return null;
  const producedKwh = kwhFrom(
    block,
    [
      'totalProductionKwh',
      'total_production_kwh',
      'produced',
      'production',
      'produced_kwh',
      'producedKwh',
      'production_kwh',
      'productionKwh',
    ],
    ['produced_wh', 'production_wh', 'producedWh'],
  );
  const consumedKwh = kwhFrom(
    block,
    [
      'totalConsumptionKwh',
      'total_consumption_kwh',
      'consumed',
      'consumption',
      'consumed_kwh',
      'consumedKwh',
      'consumption_kwh',
      'consumptionKwh',
    ],
    ['consumed_wh', 'consumption_wh', 'consumedWh'],
  );
  const gridImportedKwh = kwhFrom(
    block,
    [
      'imported',
      'import',
      'grid_imported',
      'gridImported',
      'grid_import',
      'gridImport',
      'imported_kwh',
    ],
    ['imported_wh', 'import_wh'],
  );
  const gridExportedKwh = kwhFrom(
    block,
    [
      'exported',
      'export',
      'grid_exported',
      'gridExported',
      'grid_export',
      'gridExport',
      'exported_kwh',
    ],
    ['exported_wh', 'export_wh'],
  );
  if (
    producedKwh === 0 &&
    consumedKwh === 0 &&
    gridImportedKwh === 0 &&
    gridExportedKwh === 0
  ) {
    return null;
  }
  return { producedKwh, consumedKwh, gridImportedKwh, gridExportedKwh };
}

function parseArrayPoints(
  rows: unknown[],
  period: EnergyTelemetryPeriod,
  includeMember: boolean,
): ChartPoint[] {
  const points: ChartPoint[] = [];
  for (const row of rows) {
    const record = asRecord(row);
    if (!record) continue;
    const date = pointDate(record);
    if (!date) continue;
    const productionBySource = mapNamedSeries(
      record.production_by_source ??
        record.productionBySource ??
        record.sources,
    );
    const batteryDischargeBySource = mapNamedSeries(
      record.battery_discharge_by_source ??
        record.batteryDischargeBySource ??
        record.battery_discharge,
    );
    const consumptionByMeter = new Map<number, number>();
    for (const [meterId, series] of mapNamedSeries(
      record.consumption_by_meter ?? record.consumptionByMeter ?? record.meters,
    )) {
      consumptionByMeter.set(meterId, series.kwh);
    }
    let productionKwh = kwhFrom(
      record,
      [
        'collectiveProduction',
        'collective_production',
        'production',
        'produced',
        'production_kwh',
        'produced_kwh',
        'productionKwh',
        'producedKwh',
      ],
      ['production_wh', 'produced_wh', 'energy_wh'],
    );
    if (productionKwh === 0 && productionBySource.size > 0) {
      productionKwh = roundKwh(
        [...productionBySource.values()].reduce(
          (sum, series) => sum + series.kwh,
          0,
        ),
      );
    }
    let consumptionKwh = kwhFrom(
      record,
      [
        'collectiveConsumption',
        'collective_consumption',
        'consumption',
        'consumed',
        'consumption_kwh',
        'consumed_kwh',
        'consumptionKwh',
        'consumedKwh',
      ],
      ['consumption_wh', 'consumed_wh'],
    );
    if (consumptionKwh === 0 && consumptionByMeter.size > 0) {
      consumptionKwh = roundKwh(
        [...consumptionByMeter.values()].reduce((sum, value) => sum + value, 0),
      );
    }
    let gridImportKwh = kwhFrom(
      record,
      [
        'import',
        'imported',
        'grid_import',
        'gridImport',
        'grid_imported',
        'gridImported',
      ],
      ['import_wh', 'imported_wh'],
    );
    let gridExportKwh = kwhFrom(
      record,
      [
        'export',
        'exported',
        'grid_export',
        'gridExport',
        'grid_exported',
        'gridExported',
      ],
      ['export_wh', 'exported_wh'],
    );
    if (gridImportKwh === 0 && gridExportKwh === 0) {
      if (consumptionKwh > productionKwh) {
        gridImportKwh = roundKwh(consumptionKwh - productionKwh);
      } else if (productionKwh > consumptionKwh) {
        gridExportKwh = roundKwh(productionKwh - consumptionKwh);
      }
    }
    const memberConsumptionKwh = memberConsumptionOf(record, includeMember);
    points.push({
      date,
      label: labelForDate(date, period),
      productionKwh,
      consumptionKwh,
      gridImportKwh,
      gridExportKwh,
      productionBySource,
      batteryDischargeBySource,
      consumptionByMeter,
      memberConsumptionKwh,
    });
  }
  points.sort((left, right) => left.date.getTime() - right.date.getTime());
  return points;
}

function readOptionalKwh(
  record: Record<string, unknown>,
  kwhKeys: string[],
  whKeys: string[],
): number | null {
  for (const key of kwhKeys) {
    if (!(key in record)) continue;
    return kwhFrom(record, [key], []);
  }
  for (const key of whKeys) {
    if (!(key in record)) continue;
    return kwhFrom(record, [], [key]);
  }
  return null;
}

function readOptionalBoolean(
  record: Record<string, unknown>,
  ...keys: string[]
): boolean | undefined {
  for (const key of keys) {
    if (!(key in record)) continue;
    const value = record[key];
    if (typeof value === 'boolean') return value;
    if (value === 1 || value === '1' || value === 'true') return true;
    if (value === 0 || value === '0' || value === 'false') return false;
  }
  return undefined;
}

/** Missing status keeps backward-compatible community payloads. */
function isMeasuredHyphaConsumptionStatus(
  payload: Record<string, unknown>,
): boolean {
  const raw = payload.consumptionStatus ?? payload.consumption_status;
  if (raw == null) return true;
  if (typeof raw !== 'string') return false;
  return raw.trim().toLowerCase() === 'measured';
}

function memberConsumptionOf(
  record: Record<string, unknown>,
  includeMember: boolean,
): number | null {
  if (!includeMember) return null;
  const present = readOptionalBoolean(
    record,
    'hasMemberConsumption',
    'has_member_consumption',
  );
  if (present === false) return null;
  return readOptionalKwh(
    record,
    ['memberConsumption', 'member_consumption', 'memberConsumedKwh'],
    ['member_consumption_wh', 'memberConsumptionWh'],
  );
}

function parseSeriesObject(
  chart: Record<string, unknown>,
  period: EnergyTelemetryPeriod,
  includeMember: boolean,
): ChartPoint[] {
  const labels = chart.labels;
  if (!Array.isArray(labels) || labels.length === 0) return [];
  const production = Array.isArray(chart.production) ? chart.production : [];
  const consumption = Array.isArray(chart.consumption) ? chart.consumption : [];
  const gridImport = Array.isArray(
    chart.import ?? chart.grid_import ?? chart.gridImport,
  )
    ? ((chart.import ?? chart.grid_import ?? chart.gridImport) as unknown[])
    : [];
  const gridExport = Array.isArray(
    chart.export ?? chart.grid_export ?? chart.gridExport,
  )
    ? ((chart.export ?? chart.grid_export ?? chart.gridExport) as unknown[])
    : [];
  const sourceSeries = readSeriesList(
    chart.production_by_source ?? chart.productionBySource ?? chart.sources,
  );
  const meterSeries = readSeriesList(
    chart.consumption_by_meter ?? chart.consumptionByMeter ?? chart.meters,
  );

  return labels.flatMap((label, index) => {
    const date = parsePointDate(label);
    if (!date) return [];
    const productionKwh = numberAt(production, index);
    const consumptionKwh = numberAt(consumption, index);
    let gridImportKwh = numberAt(gridImport, index);
    let gridExportKwh = numberAt(gridExport, index);
    if (gridImportKwh === 0 && gridExportKwh === 0) {
      if (consumptionKwh > productionKwh) {
        gridImportKwh = roundKwh(consumptionKwh - productionKwh);
      } else if (productionKwh > consumptionKwh) {
        gridExportKwh = roundKwh(productionKwh - consumptionKwh);
      }
    }
    const productionBySource = new Map<
      number,
      { label?: string; kwh: number }
    >();
    for (const item of sourceSeries) {
      const meterId = meterIdOf(item);
      if (meterId === undefined) continue;
      const values = Array.isArray(item.values)
        ? item.values
        : Array.isArray(item.valuesKwh)
        ? item.valuesKwh
        : [];
      productionBySource.set(meterId, {
        label: sourceNameOf(item),
        kwh: numberAt(values, index),
      });
    }
    const consumptionByMeter = new Map<number, number>();
    for (const item of meterSeries) {
      const meterId = meterIdOf(item);
      if (meterId === undefined) continue;
      const values = Array.isArray(item.values)
        ? item.values
        : Array.isArray(item.valuesKwh)
        ? item.valuesKwh
        : [];
      consumptionByMeter.set(meterId, numberAt(values, index));
    }
    const memberValues = Array.isArray(chart.memberConsumption)
      ? chart.memberConsumption
      : Array.isArray(chart.member_consumption)
      ? chart.member_consumption
      : [];
    return [
      {
        date,
        label: labelForDate(date, period),
        productionKwh,
        consumptionKwh,
        gridImportKwh,
        gridExportKwh,
        productionBySource,
        batteryDischargeBySource: new Map(),
        consumptionByMeter,
        memberConsumptionKwh:
          includeMember && (memberValues as unknown[]).length > 0
            ? numberAt(memberValues as unknown[], index)
            : null,
      },
    ];
  });
}

function numberAt(values: unknown[], index: number): number {
  const value = values[index];
  if (typeof value === 'number' && Number.isFinite(value)) {
    return roundKwh(value);
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return roundKwh(parsed);
  }
  return 0;
}

function parseChartPoints(
  payload: Record<string, unknown>,
  period: EnergyTelemetryPeriod,
  includeMember: boolean,
): ChartPoint[] {
  const raw =
    payload.chart_data ?? payload.chartData ?? payload.chart ?? payload.points;
  if (Array.isArray(raw)) return parseArrayPoints(raw, period, includeMember);
  const record = asRecord(raw);
  if (!record) return [];
  if (Array.isArray(record.points)) {
    return parseArrayPoints(record.points, period, includeMember);
  }
  return parseSeriesObject(record, period, includeMember);
}

function sliceLastMonths(points: ChartPoint[], count: number): ChartPoint[] {
  if (points.length <= count) return points;
  return points.slice(points.length - count);
}

function sum(values: number[]): number {
  return roundKwh(values.reduce((total, value) => total + value, 0));
}

/** Full-period totals from API `totalKwh`, not the (possibly partial) chart buckets. */
function declaredSourceTotalsKwh(series: KeyedSourceSeries[]): number | null {
  if (series.length === 0) return null;
  if (series.some((item) => item.declaredTotalKwh == null)) return null;
  return sum(series.map((item) => item.declaredTotalKwh ?? 0));
}

function sourceLabel(
  meterId: number,
  label: string | undefined,
  sourceLabels?: Record<number, string>,
  communityId?: number,
): string {
  return (
    label ??
    sourceLabels?.[meterId] ??
    (communityId === HYPHA_ENERGY_METRICS_COMMUNITY_ID
      ? PONTA_PRODUCTION_METER_LABELS[meterId]
      : PRODUCTION_METER_LABELS[meterId]) ??
    `Source ${meterId}`
  );
}

/**
 * Convert a Hypha.API metrics JSON body into the telemetry shape charts use.
 * Unknown / empty bodies become an enabled empty series (not placeholder
 * example charts). `2m` keeps the last two rolling 12-month buckets.
 */
export function mapHyphaEnergyMetricsToTelemetry(input: {
  body: unknown;
  communityId: number;
  period: EnergyTelemetryPeriod;
  configured: boolean;
  sourceLabels?: Record<number, string>;
  /** When set, parse member-scoped `memberConsumption` / `memberSummary`. */
  member?: string | null;
}): EnergyTelemetryResponse {
  const empty = {
    ...emptyEnergyTelemetryResponse(
      input.period,
      input.communityId,
      input.configured,
    ),
    enabled: input.configured,
    provider: 'hypha-api' as const,
  };
  if (!input.configured) return empty;

  const payload = unwrapPayload(input.body);
  if (!payload) return empty;

  const includeMember =
    Boolean(input.member?.trim()) && isMeasuredHyphaConsumptionStatus(payload);
  let points = parseChartPoints(payload, input.period, includeMember);
  const productionSeries = parseKeyedSourceSeries(
    payload.productionBySource ?? payload.production_by_source,
    input.period,
  );
  const batterySeries = parseKeyedSourceSeries(
    payload.batteryDischargeBySource ?? payload.battery_discharge_by_source,
    input.period,
  );
  if (points.length === 0 && productionSeries.length > 0) {
    points = pointsFromKeyedSources(productionSeries, input.period);
  }
  overlayKeyedSources(points, productionSeries, 'productionBySource');
  overlayKeyedSources(points, batterySeries, 'batteryDischargeBySource');
  if (input.period === '2m') {
    points = sliceLastMonths(points, 2);
  }
  if (points.length === 0) return empty;

  const labels = points.map((point) => point.label);
  const consumptionKwh = points.map((point) => point.consumptionKwh);
  const gridImportKwh = points.map((point) => point.gridImportKwh);
  const gridExportKwh = points.map((point) => point.gridExportKwh);

  const sourceIds = new Set<number>();
  const batteryIds = new Set<number>();
  const meterIds = new Set<number>();
  const sourceNames = new Map<number, string>();
  const batteryNames = new Map<number, string>();
  for (const point of points) {
    for (const [meterId, series] of point.productionBySource) {
      sourceIds.add(meterId);
      if (series.label && !sourceNames.has(meterId)) {
        sourceNames.set(meterId, series.label);
      }
    }
    for (const [meterId, series] of point.batteryDischargeBySource) {
      batteryIds.add(meterId);
      if (series.label && !batteryNames.has(meterId)) {
        batteryNames.set(meterId, series.label);
      }
    }
    for (const meterId of point.consumptionByMeter.keys())
      meterIds.add(meterId);
  }

  const productionBySource: EnergyTelemetrySourceSeries[] =
    sourceIds.size > 0
      ? [...sourceIds]
          .sort((left, right) => left - right)
          .map((meterId) => ({
            meterId,
            label: sourceLabel(
              meterId,
              sourceNames.get(meterId),
              input.sourceLabels,
              input.communityId,
            ),
            valuesKwh: points.map(
              (point) => point.productionBySource.get(meterId)?.kwh ?? 0,
            ),
          }))
      : [
          {
            meterId: 0,
            label: 'Community',
            valuesKwh: points.map((point) => point.productionKwh),
          },
        ];

  const batteryDischargeBySource: EnergyTelemetrySourceSeries[] = [
    ...batteryIds,
  ]
    .sort((left, right) => left - right)
    .map((meterId) => ({
      meterId,
      label: sourceLabel(
        meterId,
        batteryNames.get(meterId),
        input.sourceLabels,
        input.communityId,
      ),
      valuesKwh: points.map(
        (point) => point.batteryDischargeBySource.get(meterId)?.kwh ?? 0,
      ),
    }));

  const hasMemberConsumption = points.some(
    (point) => point.memberConsumptionKwh != null,
  );
  const memberConsumptionKwh = hasMemberConsumption
    ? points.map((point) => point.memberConsumptionKwh ?? 0)
    : undefined;

  const consumptionByMeter: EnergyTelemetryMeterSeries[] = [...meterIds]
    .sort((left, right) => left - right)
    .map((meterId) => ({
      meterId,
      valuesKwh: points.map(
        (point) => point.consumptionByMeter.get(meterId) ?? 0,
      ),
    }));

  const producedFromSeries = sum(
    productionBySource.map((series) => sum(series.valuesKwh)),
  );
  const batteryFromSeries = sum(
    batteryDischargeBySource.map((series) => sum(series.valuesKwh)),
  );
  const consumedFromSeries = sum(consumptionKwh);
  const importedFromSeries = sum(gridImportKwh);
  const exportedFromSeries = sum(gridExportKwh);
  const kwhTotals =
    input.period === '2m' ? null : totalsFromKwhBlock(readKwhBlock(payload));
  const declaredProduced = declaredSourceTotalsKwh(productionSeries);
  const declaredBattery = declaredSourceTotalsKwh(batterySeries);
  const hasBatteryDischarge =
    batteryFromSeries > 0 || (declaredBattery ?? 0) > 0;
  // Hypha.API `kWh.produced` / collective production can include battery
  // discharge. Community "produced" is generation only (`productionBySource`).
  // Declared per-source totals span the same window as `consumedKwh`; chart
  // buckets can be a partial slice (and `2m` always is).
  const producedKwh = hasBatteryDischarge
    ? input.period !== '2m' && declaredProduced != null
      ? declaredProduced
      : producedFromSeries
    : kwhTotals?.producedKwh ?? producedFromSeries;
  const consumedKwh = kwhTotals?.consumedKwh ?? consumedFromSeries;

  const first = points[0]!;
  const last = points[points.length - 1]!;

  return {
    enabled: true,
    configured: input.configured,
    provider: 'hypha-api',
    period: input.period,
    labels,
    consumptionKwh,
    consumptionByMeter,
    productionBySource,
    batteryDischargeBySource,
    ...(memberConsumptionKwh ? { memberConsumptionKwh } : {}),
    gridImportKwh,
    gridExportKwh,
    totals: {
      producedKwh,
      consumedKwh,
      netKwh: roundKwh(producedKwh - consumedKwh),
      gridImportedKwh:
        kwhTotals && kwhTotals.gridImportedKwh !== 0
          ? kwhTotals.gridImportedKwh
          : importedFromSeries,
      gridExportedKwh:
        kwhTotals && kwhTotals.gridExportedKwh !== 0
          ? kwhTotals.gridExportedKwh
          : exportedFromSeries,
    },
    dataFrom: first.date.toISOString(),
    dataTo: last.date.toISOString(),
    communityId: input.communityId,
  };
}
