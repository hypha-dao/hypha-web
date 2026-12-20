import { describe, expect, it } from 'vitest';

import {
  HYPHA_ENERGY_METRICS_COMMUNITY_ID,
  mapHyphaEnergyMetricsToTelemetry,
  telemetryPeriodToHyphaMetricsPeriod,
  usesHyphaEnergyMetricsApi,
} from '../hypha-energy-metrics';

const WEEK_BODY = {
  community_id: 2,
  period: 'week',
  kWh: {
    produced: 21,
    consumed: 15,
    imported: 3,
    exported: 9,
  },
  chart_data: [
    {
      date: '2026-12-11',
      production: 10,
      consumption: 8,
      import: 2,
      export: 4,
    },
    {
      date: '2026-12-12',
      production: 11,
      consumption: 7,
      import: 1,
      export: 5,
    },
  ],
};

const YEAR_BODY = {
  kWh: {
    produced: 300,
    consumed: 180,
    imported: 20,
    exported: 140,
  },
  chart_data: [
    { date: '2026-01-01T00:00:00.000Z', production: 100, consumption: 80 },
    { date: '2026-02-01T00:00:00.000Z', production: 90, consumption: 50 },
    { date: '2026-03-01T00:00:00.000Z', production: 110, consumption: 50 },
  ],
};

const LIVE_WEEK_PREVIEW_BODY = {
  communityId: 2,
  period: 'week',
  unit: 'kWh',
  collectiveSummary: {
    totalProductionKwh: 1734.771,
    totalConsumptionKwh: 1917.054,
    netGridImpactKwh: 541.831,
    avgSpotPriceEurPerKwh: 0.2055,
  },
  chartData: [
    {
      bucketStart: '2026-12-14T00:00:00+00:00',
      collectiveProduction: 411.62,
      collectiveConsumption: 394.443,
      memberAllocatedProduction: 0,
      memberConsumption: 0,
      batterySocAvg: 33.309,
      spotPriceEurPerKwh: 0.2262,
    },
  ],
};

const LIVE_WEEK_BODY = {
  communityId: 2,
  period: 'week',
  unit: 'kWh',
  collectiveSummary: {
    totalProductionKwh: 1734.771,
    totalConsumptionKwh: 1917.054,
    netGridImpactKwh: 541.831,
    avgSpotPriceEurPerKwh: 0.2055,
  },
  chartData: [
    {
      bucketStart: '2026-12-14T00:00:00+00:00',
      collectiveProduction: 411.62,
      collectiveConsumption: 394.443,
      memberAllocatedProduction: 0,
      memberConsumption: 0,
      batterySocAvg: 33.309,
      spotPriceEurPerKwh: 0.2262,
    },
    {
      bucketStart: '2026-12-15T00:00:00+00:00',
      collectiveProduction: 420.15,
      collectiveConsumption: 410.2,
      memberAllocatedProduction: 0,
      memberConsumption: 0,
      batterySocAvg: 34.1,
      spotPriceEurPerKwh: 0.2,
    },
  ],
};

const LIVE_MONTH_BODY = {
  communityId: 2,
  period: 'month',
  unit: 'kWh',
  collectiveSummary: {
    totalProductionKwh: 831.77,
    totalConsumptionKwh: 804.643,
    netGridImpactKwh: 100.1,
    avgSpotPriceEurPerKwh: 0.21,
  },
  chartData: [
    {
      bucketStart: '2026-12-14T00:00:00+00:00',
      collectiveProduction: 411.62,
      collectiveConsumption: 394.443,
      memberAllocatedProduction: 0,
      memberConsumption: 0,
      batterySocAvg: 33.309,
      spotPriceEurPerKwh: 0.2262,
    },
    {
      bucketStart: '2026-12-15T00:00:00+00:00',
      collectiveProduction: 420.15,
      collectiveConsumption: 410.2,
      memberAllocatedProduction: 0,
      memberConsumption: 0,
      batterySocAvg: 34.1,
      spotPriceEurPerKwh: 0.2,
    },
  ],
};

const LIVE_YEAR_BODY = {
  communityId: 2,
  period: 'year',
  unit: 'kWh',
  collectiveSummary: {
    totalProductionKwh: 16495.986,
    totalConsumptionKwh: 9712.568,
    netGridImpactKwh: 200.5,
    avgSpotPriceEurPerKwh: 0.12,
  },
  chartData: [
    {
      bucketStart: '2026-06-01T00:00:00+00:00',
      collectiveProduction: 4000,
      collectiveConsumption: 2500,
      memberAllocatedProduction: 0,
      memberConsumption: 0,
      batterySocAvg: null,
      spotPriceEurPerKwh: 0.11,
    },
    {
      bucketStart: '2026-07-01T00:00:00+00:00',
      collectiveProduction: 7497.986,
      collectiveConsumption: 4712.568,
      memberAllocatedProduction: 0,
      memberConsumption: 0,
      batterySocAvg: null,
      spotPriceEurPerKwh: 0.10125,
    },
    {
      bucketStart: '2026-08-01T00:00:00+00:00',
      collectiveProduction: 4998,
      collectiveConsumption: 2500,
      memberAllocatedProduction: 0,
      memberConsumption: 0,
      batterySocAvg: null,
      spotPriceEurPerKwh: 0.09,
    },
  ],
};

describe('Hypha.API metrics period mapping', () => {
  it('routes only Ponta community 2 onto the metrics API', () => {
    expect(usesHyphaEnergyMetricsApi(HYPHA_ENERGY_METRICS_COMMUNITY_ID)).toBe(
      true,
    );
    expect(usesHyphaEnergyMetricsApi(0)).toBe(false);
    expect(usesHyphaEnergyMetricsApi(7)).toBe(false);
  });

  it('maps week and month to daily periods and year to calendar YTD', () => {
    expect(telemetryPeriodToHyphaMetricsPeriod('7d')).toBe('week');
    expect(telemetryPeriodToHyphaMetricsPeriod('30d')).toBe('month');
    expect(telemetryPeriodToHyphaMetricsPeriod('12m')).toBe('year');
    expect(telemetryPeriodToHyphaMetricsPeriod('2m')).toBe('year');
    expect(telemetryPeriodToHyphaMetricsPeriod('1d')).toBe('day');
    expect(telemetryPeriodToHyphaMetricsPeriod('12w')).toBe('month');
    expect(telemetryPeriodToHyphaMetricsPeriod('90d')).toBeNull();
  });
});

describe('mapHyphaEnergyMetricsToTelemetry', () => {
  it('unwraps a { data } envelope from the metrics API', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: { data: WEEK_BODY },
      communityId: 2,
      period: '7d',
      configured: true,
    });
    expect(telemetry.labels).toEqual(['2026-12-11', '2026-12-12']);
    expect(telemetry.totals.producedKwh).toBe(21);
  });

  it('maps week daily points, kWh totals, and derived axis labels', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: WEEK_BODY,
      communityId: 2,
      period: '7d',
      configured: true,
    });

    expect(telemetry.enabled).toBe(true);
    expect(telemetry.configured).toBe(true);
    expect(telemetry.period).toBe('7d');
    expect(telemetry.labels).toEqual(['2026-12-11', '2026-12-12']);
    expect(telemetry.consumptionKwh).toEqual([8, 7]);
    expect(telemetry.productionBySource[0]?.valuesKwh).toEqual([10, 11]);
    expect(telemetry.gridImportKwh).toEqual([2, 1]);
    expect(telemetry.gridExportKwh).toEqual([4, 5]);
    expect(telemetry.totals).toEqual({
      producedKwh: 21,
      consumedKwh: 15,
      netKwh: 6,
      gridImportedKwh: 3,
      gridExportedKwh: 9,
    });
    expect(telemetry.dataFrom).toBe('2026-12-11T00:00:00.000Z');
    expect(telemetry.dataTo).toBe('2026-12-12T00:00:00.000Z');
  });

  it('maps the preview week payload instead of an empty 0 kWh series', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: LIVE_WEEK_PREVIEW_BODY,
      communityId: 2,
      period: '7d',
      configured: true,
    });

    expect(telemetry.enabled).toBe(true);
    expect(telemetry.labels).toEqual(['2026-12-14']);
    expect(telemetry.productionBySource[0]?.valuesKwh).toEqual([411.62]);
    expect(telemetry.consumptionKwh).toEqual([394.44]);
    expect(telemetry.totals.producedKwh).toBe(1734.77);
    expect(telemetry.totals.consumedKwh).toBe(1917.05);
    expect(telemetry.dataFrom).toBe('2026-12-14T00:00:00.000Z');
    expect(telemetry.dataTo).toBe('2026-12-14T00:00:00.000Z');
  });

  it('maps live week bucketStart / collectiveProduction payloads', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: LIVE_WEEK_BODY,
      communityId: 2,
      period: '7d',
      configured: true,
    });

    expect(telemetry.enabled).toBe(true);
    expect(telemetry.labels).toEqual(['2026-12-14', '2026-12-15']);
    expect(telemetry.productionBySource[0]?.valuesKwh).toEqual([
      411.62, 420.15,
    ]);
    expect(telemetry.consumptionKwh).toEqual([394.44, 410.2]);
    expect(telemetry.gridExportKwh[0]).toBe(17.18);
    expect(telemetry.gridImportKwh[0]).toBe(0);
    expect(telemetry.totals.producedKwh).toBe(1734.77);
    expect(telemetry.totals.consumedKwh).toBe(1917.05);
    expect(telemetry.totals.producedKwh).toBeGreaterThan(0);
    expect(telemetry.totals.consumedKwh).toBeGreaterThan(0);
    expect(telemetry.consumptionByMeter).toEqual([]);
    expect(telemetry.productionBySource[0]?.meterId).toBe(0);
    expect(telemetry.productionBySource[0]?.label).toBe('Community');
    expect(telemetry.dataFrom).toBe('2026-12-14T00:00:00.000Z');
    expect(telemetry.dataTo).toBe('2026-12-15T00:00:00.000Z');
  });

  it('maps day hourly points for the 1d Home Today chart', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        communityId: 2,
        period: 'day',
        unit: 'kWh',
        collectiveSummary: {
          totalProductionKwh: 12.5,
          totalConsumptionKwh: 9.25,
        },
        chartData: [
          {
            bucketStart: '2026-12-19T08:00:00+00:00',
            collectiveProduction: 5.5,
            collectiveConsumption: 4,
          },
          {
            bucketStart: '2026-12-19T09:00:00+00:00',
            collectiveProduction: 7,
            collectiveConsumption: 5.25,
          },
        ],
      },
      communityId: 2,
      period: '1d',
      configured: true,
    });

    expect(telemetry.period).toBe('1d');
    expect(telemetry.labels).toEqual(['2026-12-19T08', '2026-12-19T09']);
    expect(telemetry.productionBySource[0]?.valuesKwh).toEqual([5.5, 7]);
    expect(telemetry.consumptionKwh).toEqual([4, 5.25]);
    expect(telemetry.totals.producedKwh).toBe(12.5);
    expect(telemetry.dataFrom).toBe('2026-12-19T08:00:00.000Z');
  });

  it('rolls month daily points into ISO weeks for Overview WEEKLY (12w)', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        communityId: 2,
        period: 'month',
        chartData: [
          {
            bucketStart: '2026-12-07T00:00:00+00:00',
            collectiveProduction: 10,
            collectiveConsumption: 4,
          },
          {
            bucketStart: '2026-12-08T00:00:00+00:00',
            collectiveProduction: 20,
            collectiveConsumption: 6,
          },
          {
            bucketStart: '2026-12-14T00:00:00+00:00',
            collectiveProduction: 30,
            collectiveConsumption: 8,
          },
        ],
      },
      communityId: 2,
      period: '12w',
      configured: true,
    });

    expect(telemetry.period).toBe('12w');
    expect(telemetry.labels).toEqual(['2026-12-07', '2026-12-14']);
    expect(telemetry.productionBySource[0]?.valuesKwh).toEqual([30, 30]);
    expect(telemetry.consumptionKwh).toEqual([10, 8]);
    expect(telemetry.dataFrom).toBe('2026-12-07T00:00:00.000Z');
    expect(telemetry.dataTo).toBe('2026-12-14T00:00:00.000Z');
  });

  it('maps live month bucketStart daily points and collectiveSummary totals', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: LIVE_MONTH_BODY,
      communityId: 2,
      period: '30d',
      configured: true,
    });

    expect(telemetry.labels).toEqual(['2026-12-14', '2026-12-15']);
    expect(telemetry.productionBySource[0]?.valuesKwh[0]).toBe(411.62);
    expect(telemetry.consumptionKwh[0]).toBe(394.44);
    expect(telemetry.totals.producedKwh).toBe(831.77);
    expect(telemetry.totals.consumedKwh).toBe(804.64);
    expect(telemetry.dataFrom).toBe('2026-12-14T00:00:00.000Z');
    expect(telemetry.dataTo).toBe('2026-12-15T00:00:00.000Z');
  });

  it('maps live year monthly buckets from bucketStart', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: LIVE_YEAR_BODY,
      communityId: 2,
      period: '12m',
      configured: true,
    });

    expect(telemetry.labels).toEqual(['2026-06', '2026-07', '2026-08']);
    expect(telemetry.productionBySource[0]?.valuesKwh).toEqual([
      4000, 7497.99, 4998,
    ]);
    expect(telemetry.consumptionKwh).toEqual([2500, 4712.57, 2500]);
    expect(telemetry.totals.producedKwh).toBe(16495.99);
    expect(telemetry.totals.consumedKwh).toBe(9712.57);
    expect(telemetry.dataFrom).toBe('2026-06-01T00:00:00.000Z');
    expect(telemetry.dataTo).toBe('2026-08-01T00:00:00.000Z');
  });

  it('slices live year monthly buckets for 2m', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: LIVE_YEAR_BODY,
      communityId: 2,
      period: '2m',
      configured: true,
    });

    expect(telemetry.period).toBe('2m');
    expect(telemetry.labels).toEqual(['2026-07', '2026-08']);
    expect(telemetry.productionBySource[0]?.valuesKwh).toEqual([7497.99, 4998]);
    expect(telemetry.consumptionKwh).toEqual([4712.57, 2500]);
    expect(telemetry.totals.producedKwh).toBe(12495.99);
    expect(telemetry.totals.consumedKwh).toBe(7212.57);
    expect(telemetry.dataFrom).toBe('2026-07-01T00:00:00.000Z');
    expect(telemetry.dataTo).toBe('2026-08-01T00:00:00.000Z');
  });

  it('maps camelCase month payloads the same as snake_case week payloads', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        chartData: [
          {
            timestamp: '2026-11-30T00:00:00.000Z',
            producedKwh: 4,
            consumedKwh: 6,
          },
        ],
        totals: { producedKwh: 4, consumedKwh: 6, gridImported: 2 },
      },
      communityId: 2,
      period: '30d',
      configured: true,
    });

    expect(telemetry.labels).toEqual(['2026-11-30']);
    expect(telemetry.consumptionKwh).toEqual([6]);
    expect(telemetry.productionBySource[0]?.valuesKwh).toEqual([4]);
    expect(telemetry.gridImportKwh).toEqual([2]);
    expect(telemetry.totals.producedKwh).toBe(4);
    expect(telemetry.totals.gridImportedKwh).toBe(2);
  });

  it('maps year points as calendar YTD months from 1 January UTC', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: YEAR_BODY,
      communityId: 2,
      period: '12m',
      configured: true,
    });

    expect(telemetry.labels).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(telemetry.labels).toHaveLength(3);
    expect(telemetry.labels[0]).toBe('2026-01');
    expect(telemetry.consumptionKwh).toEqual([80, 50, 50]);
    expect(telemetry.productionBySource[0]?.valuesKwh).toEqual([100, 90, 110]);
    expect(telemetry.totals.producedKwh).toBe(300);
    expect(telemetry.dataFrom).toBe('2026-01-01T00:00:00.000Z');
  });

  it('slices calendar-year months to this month and last month for 2m', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: YEAR_BODY,
      communityId: 2,
      period: '2m',
      configured: true,
    });

    expect(telemetry.period).toBe('2m');
    expect(telemetry.labels).toEqual(['2026-02', '2026-03']);
    expect(telemetry.consumptionKwh).toEqual([50, 50]);
    expect(telemetry.totals.producedKwh).toBe(200);
    expect(telemetry.totals.consumedKwh).toBe(100);
    expect(telemetry.dataFrom).toBe('2026-02-01T00:00:00.000Z');
    expect(telemetry.dataTo).toBe('2026-03-01T00:00:00.000Z');
  });

  it('skips invalid date-only points without throwing', () => {
    let telemetry: ReturnType<typeof mapHyphaEnergyMetricsToTelemetry>;
    expect(() => {
      telemetry = mapHyphaEnergyMetricsToTelemetry({
        body: {
          chart_data: [
            { date: '2026-13', production: 1, consumption: 1 },
            { date: '2026-13-01', production: 2, consumption: 2 },
            { date: '2026-12-11', production: 4, consumption: 2 },
          ],
        },
        communityId: 2,
        period: '7d',
        configured: true,
      });
    }).not.toThrow();

    expect(telemetry!.labels).toEqual(['2026-12-11']);
    expect(telemetry!.consumptionKwh).toEqual([2]);
  });

  it('keeps per-source and per-meter series when the API sends them', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        chart_data: [
          {
            date: '2026-12-11',
            production_by_source: [
              { meter_id: 9001, label: 'School PV', kwh: 6 },
              { meter_id: 9002, label: 'Farm PV', kwh: 4 },
            ],
            consumption_by_meter: [
              { meter_id: 1, kwh: 5 },
              { meter_id: 10, kwh: 3 },
            ],
          },
        ],
      },
      communityId: 2,
      period: '7d',
      configured: true,
    });

    expect(telemetry.productionBySource.map((row) => row.meterId)).toEqual([
      9001, 9002,
    ]);
    expect(telemetry.productionBySource[0]).toMatchObject({
      label: 'School PV',
      valuesKwh: [6],
    });
    expect(telemetry.consumptionByMeter.map((row) => row.meterId)).toEqual([
      1, 10,
    ]);
    expect(telemetry.consumptionKwh).toEqual([8]);
    expect(telemetry.totals.producedKwh).toBe(10);
  });

  it('returns an enabled empty series when chart_data is missing', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: { kWh: { produced: 0, consumed: 0 }, chart_data: [] },
      communityId: 2,
      period: '7d',
      configured: true,
    });

    expect(telemetry.enabled).toBe(true);
    expect(telemetry.configured).toBe(true);
    expect(telemetry.dataFrom).toBeNull();
    expect(telemetry.totals.producedKwh).toBe(0);
    expect(telemetry.productionBySource).toEqual([]);
  });

  it('returns an enabled empty series for a malformed body', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: 'not-json-object',
      communityId: 2,
      period: '12m',
      configured: true,
    });

    expect(telemetry.enabled).toBe(true);
    expect(telemetry.dataFrom).toBeNull();
    expect(telemetry.labels.length).toBeGreaterThan(0);
  });

  it('stays disabled when the metrics API is not configured', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: WEEK_BODY,
      communityId: 2,
      period: '7d',
      configured: false,
    });

    expect(telemetry.enabled).toBe(false);
    expect(telemetry.configured).toBe(false);
    expect(telemetry.dataFrom).toBeNull();
  });
});
