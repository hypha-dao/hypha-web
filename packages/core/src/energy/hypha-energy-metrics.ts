/**
 * Map Hypha.API community metrics onto the space-energy telemetry payload.
 *
 * Ponta do Sol (`factoryCommunityId` 2) is served from
 * `GET /v1/communities/{id}/metrics?period=week|month|year` instead of Azure
 * `accounting.interval_readings`. Week and month are daily points; year is
 * calendar year-to-date monthly points from 1 January UTC (not a rolling
 * 12 months).
 */

import { emptyEnergyTelemetryResponse } from './server/telemetry-assemble';
import { PRODUCTION_METER_LABELS } from './server/telemetry-types';
import type {
  EnergyTelemetryMeterSeries,
  EnergyTelemetryPeriod,
  EnergyTelemetryResponse,
  EnergyTelemetrySourceSeries,
} from './server/telemetry-types';

/** On-chain / Azure `community_id` for Ponta do Sol. */
export const HYPHA_ENERGY_METRICS_COMMUNITY_ID = 2;

export const HYPHA_ENERGY_METRICS_PERIODS = ['week', 'month', 'year'] as const;

export type HyphaEnergyMetricsPeriod =
  (typeof HYPHA_ENERGY_METRICS_PERIODS)[number];

export function usesHyphaEnergyMetricsApi(communityId: number): boolean {
  return communityId === HYPHA_ENERGY_METRICS_COMMUNITY_ID;
}

/**
 * Chart periods the metrics endpoint can serve. `2m` (member-home this/last
 * month) reuses calendar-year monthly points. Unmapped periods stay off Azure
 * for Ponta so a 90s `interval_readings` scan cannot block the UI.
 */
export function telemetryPeriodToHyphaMetricsPeriod(
  period: EnergyTelemetryPeriod,
): HyphaEnergyMetricsPeriod | null {
  if (period === '7d') return 'week';
  if (period === '30d') return 'month';
  if (period === '12m' || period === '2m') return 'year';
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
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
  const kwh = readNumber(record, ...kwhKeys);
  if (kwh !== undefined) return roundKwh(kwh);
  const wh = readNumber(record, ...whKeys);
  if (wh !== undefined) return roundKwh(wh / 1000);
  return 0;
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

function labelForDate(date: Date, monthly: boolean): string {
  return monthly
    ? date.toISOString().slice(0, 7)
    : date.toISOString().slice(0, 10);
}

function isMonthlyPeriod(period: EnergyTelemetryPeriod): boolean {
  return period === '12m' || period === '2m';
}

type ChartPoint = {
  date: Date;
  label: string;
  productionKwh: number;
  consumptionKwh: number;
  gridImportKwh: number;
  gridExportKwh: number;
  productionBySource: Map<number, { label?: string; kwh: number }>;
  consumptionByMeter: Map<number, number>;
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

function mapNamedSeries(
  value: unknown,
): Map<number, { label?: string; kwh: number }> {
  const mapped = new Map<number, { label?: string; kwh: number }>();
  for (const item of readSeriesList(value)) {
    const meterId = meterIdOf(item);
    if (meterId === undefined) continue;
    const label =
      typeof item.label === 'string' && item.label.trim()
        ? item.label.trim()
        : undefined;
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

function parseArrayPoints(rows: unknown[], monthly: boolean): ChartPoint[] {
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
    points.push({
      date,
      label: labelForDate(date, monthly),
      productionKwh,
      consumptionKwh,
      gridImportKwh,
      gridExportKwh,
      productionBySource,
      consumptionByMeter,
    });
  }
  points.sort((left, right) => left.date.getTime() - right.date.getTime());
  return points;
}

function parseSeriesObject(
  chart: Record<string, unknown>,
  monthly: boolean,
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
        label:
          typeof item.label === 'string' && item.label.trim()
            ? item.label.trim()
            : undefined,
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
    return [
      {
        date,
        label: labelForDate(date, monthly),
        productionKwh,
        consumptionKwh,
        gridImportKwh,
        gridExportKwh,
        productionBySource,
        consumptionByMeter,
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
  monthly: boolean,
): ChartPoint[] {
  const raw =
    payload.chart_data ?? payload.chartData ?? payload.chart ?? payload.points;
  if (Array.isArray(raw)) return parseArrayPoints(raw, monthly);
  const record = asRecord(raw);
  if (!record) return [];
  if (Array.isArray(record.points)) {
    return parseArrayPoints(record.points, monthly);
  }
  return parseSeriesObject(record, monthly);
}

function sliceLastMonths(points: ChartPoint[], count: number): ChartPoint[] {
  if (points.length <= count) return points;
  return points.slice(points.length - count);
}

function sum(values: number[]): number {
  return roundKwh(values.reduce((total, value) => total + value, 0));
}

function sourceLabel(
  meterId: number,
  label: string | undefined,
  sourceLabels?: Record<number, string>,
): string {
  return (
    sourceLabels?.[meterId] ??
    label ??
    PRODUCTION_METER_LABELS[meterId] ??
    `Source ${meterId}`
  );
}

/**
 * Convert a Hypha.API metrics JSON body into the telemetry shape charts use.
 * Unknown / empty bodies become an enabled empty series (not placeholder
 * example charts). `2m` keeps the last two calendar-year months.
 */
export function mapHyphaEnergyMetricsToTelemetry(input: {
  body: unknown;
  communityId: number;
  period: EnergyTelemetryPeriod;
  configured: boolean;
  sourceLabels?: Record<number, string>;
}): EnergyTelemetryResponse {
  const empty = {
    ...emptyEnergyTelemetryResponse(
      input.period,
      input.communityId,
      input.configured,
    ),
    enabled: input.configured,
  };
  if (!input.configured) return empty;

  const payload = unwrapPayload(input.body);
  if (!payload) return empty;

  const monthly = isMonthlyPeriod(input.period);
  let points = parseChartPoints(payload, monthly);
  if (input.period === '2m') {
    points = sliceLastMonths(points, 2);
  }
  if (points.length === 0) return empty;

  const labels = points.map((point) => point.label);
  const consumptionKwh = points.map((point) => point.consumptionKwh);
  const gridImportKwh = points.map((point) => point.gridImportKwh);
  const gridExportKwh = points.map((point) => point.gridExportKwh);

  const sourceIds = new Set<number>();
  const meterIds = new Set<number>();
  const sourceNames = new Map<number, string>();
  for (const point of points) {
    for (const [meterId, series] of point.productionBySource) {
      sourceIds.add(meterId);
      if (series.label && !sourceNames.has(meterId)) {
        sourceNames.set(meterId, series.label);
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
  const consumedFromSeries = sum(consumptionKwh);
  const importedFromSeries = sum(gridImportKwh);
  const exportedFromSeries = sum(gridExportKwh);
  const kwhTotals =
    input.period === '2m' ? null : totalsFromKwhBlock(readKwhBlock(payload));

  const first = points[0]!;
  const last = points[points.length - 1]!;

  return {
    enabled: true,
    configured: input.configured,
    period: input.period,
    labels,
    consumptionKwh,
    consumptionByMeter,
    productionBySource,
    gridImportKwh,
    gridExportKwh,
    totals: {
      producedKwh: kwhTotals?.producedKwh ?? producedFromSeries,
      consumedKwh: kwhTotals?.consumedKwh ?? consumedFromSeries,
      netKwh: roundKwh(
        (kwhTotals?.producedKwh ?? producedFromSeries) -
          (kwhTotals?.consumedKwh ?? consumedFromSeries),
      ),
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
