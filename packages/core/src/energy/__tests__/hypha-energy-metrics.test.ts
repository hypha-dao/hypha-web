import { describe, expect, it } from 'vitest';

import {
  HYPHA_API_COMMUNITY_BASELINE,
  HYPHA_ENERGY_METRICS_COMMUNITY_ID,
  NETHERLANDS_001_FACTORY_COMMUNITY_ID,
  NETHERLANDS_001_HYPHA_API_COMMUNITY_ID,
  hyphaApiCommunityId,
  isEnergyFactoryCommunityId,
  isHyphaApiCommunityCatalogBody,
  mapHyphaEnergyMetricsToTelemetry,
  parseHyphaApiCommunityMap,
  telemetryPeriodToHyphaMetricsPeriod,
  usesHyphaEnergyMetricsApi,
} from '../hypha-energy-metrics';

const LIVE_HYPHA_API_COMMUNITIES = [
  { id: 2, factoryCommunityId: 2, name: 'Ponta do Sol Energy Community' },
  {
    id: 8,
    factoryCommunityId: 7,
    name: 'Energiecommunity Wateringse Veld',
  },
  { id: 7, factoryCommunityId: 8, name: 'Viseu-001' },
  { id: 6, factoryCommunityId: 9, name: 'Netherlands-001' },
];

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

describe('Hypha.API community catalog mapping', () => {
  it('treats factoryCommunityId 0 as a valid id, not missing', () => {
    expect(isEnergyFactoryCommunityId(0)).toBe(true);
    expect(isEnergyFactoryCommunityId(2)).toBe(true);
    expect(isEnergyFactoryCommunityId(-1)).toBe(false);
    expect(isEnergyFactoryCommunityId(1.5)).toBe(false);
    expect(isEnergyFactoryCommunityId(null)).toBe(false);
    expect(isEnergyFactoryCommunityId(undefined)).toBe(false);
  });

  it('keeps Ponta 2 and Netherlands-001 factory 9 on the baseline map', () => {
    expect(usesHyphaEnergyMetricsApi(HYPHA_ENERGY_METRICS_COMMUNITY_ID)).toBe(
      true,
    );
    expect(
      usesHyphaEnergyMetricsApi(NETHERLANDS_001_FACTORY_COMMUNITY_ID),
    ).toBe(true);
    expect(usesHyphaEnergyMetricsApi(0)).toBe(false);
    expect(usesHyphaEnergyMetricsApi(6)).toBe(false);
    expect(usesHyphaEnergyMetricsApi(7)).toBe(false);
    expect(HYPHA_API_COMMUNITY_BASELINE.get(2)).toBe(2);
    expect(HYPHA_API_COMMUNITY_BASELINE.get(9)).toBe(6);
  });

  it('maps Netherlands-001 factory 9 onto Hypha.API community 6 and never factory 6', () => {
    expect(hyphaApiCommunityId(HYPHA_ENERGY_METRICS_COMMUNITY_ID)).toBe(
      HYPHA_ENERGY_METRICS_COMMUNITY_ID,
    );
    expect(hyphaApiCommunityId(NETHERLANDS_001_FACTORY_COMMUNITY_ID)).toBe(
      NETHERLANDS_001_HYPHA_API_COMMUNITY_ID,
    );
    expect(
      hyphaApiCommunityId(NETHERLANDS_001_HYPHA_API_COMMUNITY_ID),
    ).toBeUndefined();
    expect(NETHERLANDS_001_HYPHA_API_COMMUNITY_ID).not.toBe(
      NETHERLANDS_001_FACTORY_COMMUNITY_ID,
    );
  });

  it('discovers newly linked factory ids from GET /v1/communities', () => {
    const map = parseHyphaApiCommunityMap(LIVE_HYPHA_API_COMMUNITIES);
    expect(map).not.toBeNull();

    expect(hyphaApiCommunityId(2, map!)).toBe(2);
    expect(hyphaApiCommunityId(7, map!)).toBe(8);
    expect(hyphaApiCommunityId(8, map!)).toBe(7);
    expect(hyphaApiCommunityId(9, map!)).toBe(6);
    expect(hyphaApiCommunityId(6, map!)).toBeUndefined();
    expect(hyphaApiCommunityId(0, map!)).toBeUndefined();
    expect(usesHyphaEnergyMetricsApi(7, map!)).toBe(true);
    expect(usesHyphaEnergyMetricsApi(6, map!)).toBe(false);
  });

  it('keeps factoryCommunityId 0 when Hypha.API links it', () => {
    const map = parseHyphaApiCommunityMap([
      { id: 10, factoryCommunityId: 0 },
      { id: 2, factoryCommunityId: 2 },
    ]);
    expect(map).not.toBeNull();
    expect(hyphaApiCommunityId(0, map!)).toBe(10);
    expect(usesHyphaEnergyMetricsApi(0, map!)).toBe(true);
  });

  it('skips null factory ids and drops conflicting duplicates', () => {
    const map = parseHyphaApiCommunityMap([
      { id: 2, factoryCommunityId: 2 },
      { id: 99, factoryCommunityId: null },
      { id: 4, factoryCommunityId: 11 },
      { id: 5, factoryCommunityId: 11 },
      { id: 4, factoryCommunityId: 11 },
      { id: 12, factory_community_id: 12 },
    ]);
    expect(map).not.toBeNull();
    expect(hyphaApiCommunityId(2, map!)).toBe(2);
    expect(hyphaApiCommunityId(11, map!)).toBeUndefined();
    expect(hyphaApiCommunityId(12, map!)).toBe(12);
    expect(map!.has(99)).toBe(false);
  });

  it('unwraps a { data } community list envelope', () => {
    const map = parseHyphaApiCommunityMap({
      data: LIVE_HYPHA_API_COMMUNITIES,
    });
    expect(map).not.toBeNull();
    expect(hyphaApiCommunityId(7, map!)).toBe(8);
    expect(hyphaApiCommunityId(9, map!)).toBe(6);
  });

  it('returns an empty map for a valid empty catalog and null for a malformed body', () => {
    expect(isHyphaApiCommunityCatalogBody([])).toBe(true);
    expect(parseHyphaApiCommunityMap([])).toEqual(new Map());
    expect(
      parseHyphaApiCommunityMap([{ id: 1, factoryCommunityId: null }]),
    ).toEqual(new Map());
    expect(isHyphaApiCommunityCatalogBody({ error: 'nope' })).toBe(false);
    expect(parseHyphaApiCommunityMap(null)).toBeNull();
    expect(parseHyphaApiCommunityMap({ error: 'nope' })).toBeNull();
    expect(parseHyphaApiCommunityMap('communities')).toBeNull();
  });

  it('maps chart periods onto live rolling Hypha.API windows', () => {
    expect(telemetryPeriodToHyphaMetricsPeriod('1d')).toBe('day');
    expect(telemetryPeriodToHyphaMetricsPeriod('7d')).toBe('7d');
    expect(telemetryPeriodToHyphaMetricsPeriod('30d')).toBe('30d');
    expect(telemetryPeriodToHyphaMetricsPeriod('90d')).toBe('90d');
    expect(telemetryPeriodToHyphaMetricsPeriod('12w')).toBe('12w');
    expect(telemetryPeriodToHyphaMetricsPeriod('12m')).toBe('12m');
    expect(telemetryPeriodToHyphaMetricsPeriod('2m')).toBe('12m');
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

  it('keeps 12w weekly buckets from the API without rolling daily points', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        communityId: 2,
        period: '12w',
        chartData: [
          {
            bucketStart: '2026-12-07T00:00:00+00:00',
            collectiveProduction: 30,
            collectiveConsumption: 10,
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

  it('maps 90d daily buckets instead of an empty series', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        communityId: 2,
        period: '90d',
        chartData: [
          {
            bucketStart: '2026-09-21T00:00:00+00:00',
            collectiveProduction: 12,
            collectiveConsumption: 9,
          },
          {
            bucketStart: '2026-12-19T00:00:00+00:00',
            collectiveProduction: 18,
            collectiveConsumption: 11,
          },
        ],
      },
      communityId: 2,
      period: '90d',
      configured: true,
    });

    expect(telemetry.period).toBe('90d');
    expect(telemetry.labels).toEqual(['2026-09-21', '2026-12-19']);
    expect(telemetry.productionBySource[0]?.valuesKwh).toEqual([12, 18]);
    expect(telemetry.consumptionKwh).toEqual([9, 11]);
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

  it('parses top-level productionBySource and batteryDischargeBySource separately', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        communityId: 2,
        period: '7d',
        collectiveSummary: {
          totalProductionKwh: 1665.906,
          totalConsumptionKwh: 1917.054,
        },
        chartData: [
          {
            bucketStart: '2026-12-14T00:00:00+00:00',
            collectiveProduction: 411.62,
            collectiveConsumption: 394.443,
          },
        ],
        productionBySource: [
          {
            meterId: 9001,
            sourceName: 'Ponta do Sol School Solar',
            totalKwh: 1343.474,
            series: [
              { bucketStart: '2026-12-14T00:00:00+00:00', kwh: 208.642 },
            ],
          },
          {
            meterId: 9002,
            sourceName: 'Ponta Apartment Solar',
            totalKwh: 322.432,
            series: [{ bucketStart: '2026-12-14T00:00:00+00:00', kwh: 50.075 }],
          },
        ],
        batteryDischargeBySource: [
          {
            meterId: 9003,
            sourceName: 'Ponta Community Battery',
            totalKwh: 635.666,
            series: [
              { bucketStart: '2026-12-14T00:00:00+00:00', kwh: 152.903 },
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
      label: 'Ponta do Sol School Solar',
      valuesKwh: [208.64],
    });
    expect(telemetry.productionBySource[1]).toMatchObject({
      label: 'Ponta Apartment Solar',
      valuesKwh: [50.08],
    });
    expect(telemetry.batteryDischargeBySource).toEqual([
      {
        meterId: 9003,
        label: 'Ponta Community Battery',
        valuesKwh: [152.9],
      },
    ]);
    // Generation declared totals span the same window as consumedKwh (not the
    // single chart bucket). collectiveSummary / kWh.produced can include discharge.
    expect(telemetry.totals.producedKwh).toBe(1665.9);
    expect(telemetry.totals.consumedKwh).toBe(1917.05);
    expect(telemetry.totals.netKwh).toBe(-251.15);
    expect(telemetry.consumptionByMeter).toEqual([]);
  });

  it('excludes battery discharge from produced totals when kWh.produced includes it', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        kWh: { produced: 2343.56, consumed: 2200 },
        productionBySource: [
          {
            meterId: 9001,
            sourceName: 'Ponta do Sol School Solar',
            totalKwh: 1377.34,
            series: [
              { bucketStart: '2026-12-14T00:00:00+00:00', kwh: 1377.34 },
            ],
          },
          {
            meterId: 9002,
            sourceName: 'Ponta Apartment Solar',
            totalKwh: 330.56,
            series: [{ bucketStart: '2026-12-14T00:00:00+00:00', kwh: 330.56 }],
          },
        ],
        batteryDischargeBySource: [
          {
            meterId: 9003,
            sourceName: 'Ponta Community Battery',
            totalKwh: 635.68,
            series: [{ bucketStart: '2026-12-14T00:00:00+00:00', kwh: 635.68 }],
          },
        ],
        chartData: [
          {
            bucketStart: '2026-12-14T00:00:00+00:00',
            collectiveProduction: 2343.56,
            collectiveConsumption: 2200,
          },
        ],
      },
      communityId: 2,
      period: '7d',
      configured: true,
    });

    expect(telemetry.provider).toBe('hypha-api');
    expect(telemetry.totals.producedKwh).toBe(1707.9);
    expect(telemetry.totals.consumedKwh).toBe(2200);
    expect(telemetry.totals.netKwh).toBe(-492.1);
    expect(telemetry.batteryDischargeBySource[0]?.valuesKwh).toEqual([635.68]);
    expect(telemetry.productionBySource.map((row) => row.valuesKwh)).toEqual([
      [1377.34],
      [330.56],
    ]);
  });

  it('uses sliced 2m buckets instead of full-period declared solar totals', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        kWh: { produced: 3000, consumed: 2000 },
        productionBySource: [
          {
            meterId: 9001,
            sourceName: 'Ponta do Sol School Solar',
            totalKwh: 2000,
            series: [
              { bucketStart: '2026-01-01T00:00:00.000Z', kwh: 800 },
              { bucketStart: '2026-02-01T00:00:00.000Z', kwh: 700 },
              { bucketStart: '2026-03-01T00:00:00.000Z', kwh: 500 },
            ],
          },
        ],
        batteryDischargeBySource: [
          {
            meterId: 9003,
            sourceName: 'Ponta Community Battery',
            totalKwh: 400,
            series: [
              { bucketStart: '2026-01-01T00:00:00.000Z', kwh: 100 },
              { bucketStart: '2026-02-01T00:00:00.000Z', kwh: 150 },
              { bucketStart: '2026-03-01T00:00:00.000Z', kwh: 150 },
            ],
          },
        ],
        chartData: [
          {
            bucketStart: '2026-01-01T00:00:00.000Z',
            collectiveConsumption: 900,
          },
          {
            bucketStart: '2026-02-01T00:00:00.000Z',
            collectiveConsumption: 600,
          },
          {
            bucketStart: '2026-03-01T00:00:00.000Z',
            collectiveConsumption: 500,
          },
        ],
      },
      communityId: 2,
      period: '2m',
      configured: true,
    });

    expect(telemetry.period).toBe('2m');
    expect(telemetry.productionBySource[0]?.valuesKwh).toEqual([700, 500]);
    expect(telemetry.totals.producedKwh).toBe(1200);
    expect(telemetry.totals.consumedKwh).toBe(1100);
    expect(telemetry.totals.netKwh).toBe(100);
  });

  it('treats a declared 0 kWh solar total as present, not missing', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        kWh: { produced: 800, consumed: 200 },
        productionBySource: [
          {
            meterId: 9001,
            sourceName: 'Ponta do Sol School Solar',
            totalKwh: 0,
            series: [{ bucketStart: '2026-12-14T00:00:00+00:00', kwh: 50 }],
          },
          {
            meterId: 9002,
            sourceName: 'Ponta Apartment Solar',
            totalKwh: 100,
            series: [{ bucketStart: '2026-12-14T00:00:00+00:00', kwh: 20 }],
          },
        ],
        batteryDischargeBySource: [
          {
            meterId: 9003,
            sourceName: 'Ponta Community Battery',
            totalKwh: 700,
            series: [{ bucketStart: '2026-12-14T00:00:00+00:00', kwh: 10 }],
          },
        ],
        chartData: [
          {
            bucketStart: '2026-12-14T00:00:00+00:00',
            collectiveConsumption: 200,
          },
        ],
      },
      communityId: 2,
      period: '7d',
      configured: true,
    });

    expect(telemetry.totals.producedKwh).toBe(100);
    expect(telemetry.totals.consumedKwh).toBe(200);
    expect(telemetry.totals.netKwh).toBe(-100);
  });

  it('uses declared solar totals when battery buckets are 0 but a total is declared', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        kWh: { produced: 2343.56, consumed: 2200 },
        productionBySource: [
          {
            meterId: 9001,
            sourceName: 'Ponta do Sol School Solar',
            totalKwh: 1377.34,
            series: [{ bucketStart: '2026-12-14T00:00:00+00:00', kwh: 0 }],
          },
          {
            meterId: 9002,
            sourceName: 'Ponta Apartment Solar',
            totalKwh: 330.56,
            series: [{ bucketStart: '2026-12-14T00:00:00+00:00', kwh: 0 }],
          },
        ],
        batteryDischargeBySource: [
          {
            meterId: 9003,
            sourceName: 'Ponta Community Battery',
            totalKwh: 635.68,
            series: [{ bucketStart: '2026-12-14T00:00:00+00:00', kwh: 0 }],
          },
        ],
        chartData: [
          {
            bucketStart: '2026-12-14T00:00:00+00:00',
            collectiveProduction: 2343.56,
            collectiveConsumption: 2200,
          },
        ],
      },
      communityId: 2,
      period: '7d',
      configured: true,
    });

    expect(telemetry.totals.producedKwh).toBe(1707.9);
    expect(telemetry.totals.consumedKwh).toBe(2200);
    expect(telemetry.totals.netKwh).toBe(-492.1);
    expect(telemetry.batteryDischargeBySource[0]?.valuesKwh).toEqual([0]);
  });

  it('keeps Ponta meter labels on community 2 and Azure fallbacks on 9', () => {
    const body = {
      chart_data: [
        {
          date: '2026-12-11',
          production_by_source: [{ meter_id: 9001, kwh: 6 }],
        },
      ],
    };

    const ponta = mapHyphaEnergyMetricsToTelemetry({
      body,
      communityId: HYPHA_ENERGY_METRICS_COMMUNITY_ID,
      period: '7d',
      configured: true,
    });
    const netherlands = mapHyphaEnergyMetricsToTelemetry({
      body,
      communityId: NETHERLANDS_001_FACTORY_COMMUNITY_ID,
      period: '7d',
      configured: true,
    });

    expect(ponta.productionBySource[0]?.label).toBe(
      'Ponta do Sol School Solar',
    );
    expect(netherlands.productionBySource[0]?.label).toBe('Solar park');
    expect(netherlands.communityId).toBe(NETHERLANDS_001_FACTORY_COMMUNITY_ID);
  });

  it('does not invent per-member or per-meter consumption from community totals', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        communityId: NETHERLANDS_001_HYPHA_API_COMMUNITY_ID,
        collectiveSummary: { totalConsumptionKwh: 12.5 },
        chartData: [
          {
            bucketStart: '2026-12-04T00:00:00+00:00',
            collectiveConsumption: 4.25,
          },
          {
            bucketStart: '2026-12-05T00:00:00+00:00',
            collectiveConsumption: 8.25,
          },
        ],
      },
      communityId: NETHERLANDS_001_FACTORY_COMMUNITY_ID,
      period: '7d',
      configured: true,
      member: '0x1111111111111111111111111111111111111111',
    });

    expect(telemetry.communityId).toBe(NETHERLANDS_001_FACTORY_COMMUNITY_ID);
    expect(telemetry.consumptionKwh).toEqual([4.25, 8.25]);
    expect(telemetry.totals.consumedKwh).toBe(12.5);
    expect(telemetry.consumptionByMeter).toEqual([]);
    expect(telemetry.memberConsumptionKwh).toBeUndefined();
  });

  it('maps per-user metrics memberConsumption when a member was requested', () => {
    const body = {
      userId: 'fd314bbf-e453-45fb-8ca5-04c95e4bcdb8',
      communityId: 2,
      consumptionStatus: 'measured',
      period: '30d',
      unit: 'kWh',
      collectiveSummary: {
        totalProductionKwh: 11015.067,
        totalConsumptionKwh: 10721.906,
      },
      memberSummary: {
        allocatedProductionKwh: 1001.37,
        totalConsumptionKwh: 812.913,
      },
      chartData: [
        {
          bucketStart: '2026-11-29T00:00:00+00:00',
          collectiveProduction: 398.65,
          collectiveConsumption: 297.507,
          memberAllocatedProduction: 39.865,
          memberConsumption: 27.562,
          hasMemberConsumption: true,
        },
        {
          bucketStart: '2026-11-30T00:00:00+00:00',
          collectiveProduction: 400,
          collectiveConsumption: 300,
          memberAllocatedProduction: 40,
          memberConsumption: 12.5,
          hasMemberConsumption: true,
        },
      ],
    };

    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body,
      communityId: 2,
      period: '30d',
      configured: true,
      member: 'fd314bbf-e453-45fb-8ca5-04c95e4bcdb8',
    });

    expect(telemetry.memberConsumptionKwh).toEqual([27.56, 12.5]);
    expect(telemetry.consumptionKwh).toEqual([297.51, 300]);
    expect(telemetry.consumptionByMeter).toEqual([]);
    expect(telemetry.totals.consumedKwh).toBe(10721.91);
  });

  it('zeros buckets with hasMemberConsumption false without dropping the series', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        consumptionStatus: 'measured',
        chartData: [
          {
            bucketStart: '2026-11-29T00:00:00+00:00',
            collectiveConsumption: 10,
            memberConsumption: 0,
            hasMemberConsumption: false,
          },
          {
            bucketStart: '2026-11-30T00:00:00+00:00',
            collectiveConsumption: 12,
            memberConsumption: 4.25,
            hasMemberConsumption: true,
          },
        ],
      },
      communityId: 2,
      period: '7d',
      configured: true,
      member: 'fd314bbf-e453-45fb-8ca5-04c95e4bcdb8',
    });

    expect(telemetry.memberConsumptionKwh).toEqual([0, 4.25]);
  });

  it('omits memberConsumption when every bucket has hasMemberConsumption false', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        consumptionStatus: 'measured',
        chartData: [
          {
            bucketStart: '2026-11-29T00:00:00+00:00',
            collectiveConsumption: 10,
            memberConsumption: 0,
            hasMemberConsumption: false,
          },
        ],
      },
      communityId: 2,
      period: '7d',
      configured: true,
      member: 'fd314bbf-e453-45fb-8ca5-04c95e4bcdb8',
    });

    expect(telemetry.memberConsumptionKwh).toBeUndefined();
  });

  it('omits memberConsumption when consumptionStatus is not measured', () => {
    const telemetry = mapHyphaEnergyMetricsToTelemetry({
      body: {
        consumptionStatus: 'unavailable',
        chartData: [
          {
            bucketStart: '2026-11-29T00:00:00+00:00',
            collectiveConsumption: 10,
            memberConsumption: 4.25,
            hasMemberConsumption: true,
          },
        ],
      },
      communityId: 2,
      period: '7d',
      configured: true,
      member: 'fd314bbf-e453-45fb-8ca5-04c95e4bcdb8',
    });

    expect(telemetry.memberConsumptionKwh).toBeUndefined();
    expect(telemetry.consumptionKwh).toEqual([10]);
  });

  it('reads memberConsumption only when a member was requested', () => {
    const body = {
      chartData: [
        {
          bucketStart: '2026-12-14T00:00:00+00:00',
          collectiveProduction: 10,
          collectiveConsumption: 8,
          memberConsumption: 3.25,
        },
        {
          bucketStart: '2026-12-15T00:00:00+00:00',
          collectiveProduction: 11,
          collectiveConsumption: 7,
          memberConsumption: 1.5,
        },
      ],
    };

    const community = mapHyphaEnergyMetricsToTelemetry({
      body,
      communityId: 2,
      period: '7d',
      configured: true,
    });
    expect(community.memberConsumptionKwh).toBeUndefined();

    const member = mapHyphaEnergyMetricsToTelemetry({
      body,
      communityId: 2,
      period: '7d',
      configured: true,
      member: '0x1111111111111111111111111111111111111111',
    });
    expect(member.memberConsumptionKwh).toEqual([3.25, 1.5]);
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
