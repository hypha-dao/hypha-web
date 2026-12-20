import { describe, expect, it } from 'vitest';

import { assembleEnergyTelemetry } from '../server/telemetry-assemble';

describe('assembleEnergyTelemetry', () => {
  const now = new Date('2026-10-29T18:00:00.000Z');

  it('aggregates supplied windowed rows into totals and a date range', () => {
    const telemetry = assembleEnergyTelemetry({
      period: '7d',
      communityId: 2,
      configured: true,
      now,
      rows: [
        {
          bucket: '2026-10-28T00:00:00.000Z',
          kind: 'production',
          meter_id: 9001,
          total_wh: '2500',
        },
        {
          bucket: '2026-10-28T00:00:00.000Z',
          kind: 'consumption',
          meter_id: 7,
          total_wh: '1000',
        },
        {
          bucket: '2026-10-29T00:00:00.000Z',
          kind: 'consumption',
          meter_id: 8,
          total_wh: '4000',
        },
      ],
      sourceLabels: { 9001: 'Ponta school PV' },
    });

    expect(telemetry.enabled).toBe(true);
    expect(telemetry.provider).toBe('azure');
    expect(telemetry.communityId).toBe(2);
    expect(telemetry.productionBySource[0]).toMatchObject({
      meterId: 9001,
      label: 'Ponta school PV',
    });
    expect(telemetry.consumptionByMeter.map((row) => row.meterId)).toEqual([
      7, 8,
    ]);
    expect(telemetry.totals.producedKwh).toBe(2.5);
    expect(telemetry.totals.consumedKwh).toBe(5);
    expect(telemetry.dataFrom).toBe('2026-10-28T00:00:00.000Z');
    expect(telemetry.dataTo).toBe('2026-10-29T00:00:00.000Z');
    expect(telemetry.labels.at(-1)).toBe('2026-10-29');
  });

  it('ignores readings that fall outside the displayed window', () => {
    const telemetry = assembleEnergyTelemetry({
      period: '7d',
      communityId: 2,
      configured: true,
      now: new Date('2026-12-09T12:00:00.000Z'),
      rows: [
        {
          bucket: '2026-12-01T00:00:00.000Z',
          kind: 'production',
          meter_id: 9001,
          total_wh: '9000000',
        },
      ],
    });

    expect(telemetry.dataFrom).toBeNull();
    expect(telemetry.totals.producedKwh).toBe(0);
    expect(telemetry.productionBySource).toEqual([]);
  });

  it('keeps the rolling window on the clock when readings lag', () => {
    const telemetry = assembleEnergyTelemetry({
      period: '7d',
      communityId: 2,
      configured: true,
      now: new Date('2026-12-08T18:00:00.000Z'),
      rows: [
        {
          bucket: '2026-12-05T00:00:00.000Z',
          kind: 'consumption',
          meter_id: 7,
          total_wh: '1000',
          last_reading: '2026-12-05T20:00:00.000Z',
        },
      ],
    });

    expect(telemetry.labels.at(-1)).toBe('2026-12-08');
    expect(telemetry.labels).toHaveLength(7);
    expect(telemetry.dataTo).toBe('2026-12-05T20:00:00.000Z');
    expect(telemetry.consumptionKwh.at(-1)).toBe(0);
  });

  it('uses first/last reading timestamps for the range, not date_trunc buckets', () => {
    const telemetry = assembleEnergyTelemetry({
      period: '12w',
      communityId: 2,
      configured: true,
      now,
      rows: [
        {
          bucket: '2026-10-26T00:00:00.000Z',
          kind: 'consumption',
          meter_id: 7,
          total_wh: '1000',
          first_reading: '2026-10-26T08:15:00.000Z',
          last_reading: '2026-10-29T16:45:00.000Z',
        },
      ],
    });

    expect(telemetry.dataFrom).toBe('2026-10-26T08:15:00.000Z');
    expect(telemetry.dataTo).toBe('2026-10-29T16:45:00.000Z');
  });

  it('rolls daily buckets into weekly keys', () => {
    const telemetry = assembleEnergyTelemetry({
      period: '12w',
      communityId: 2,
      configured: true,
      now,
      rows: [
        {
          bucket: '2026-10-28T00:00:00.000Z',
          kind: 'consumption',
          meter_id: 7,
          total_wh: '1000',
        },
        {
          bucket: '2026-10-29T00:00:00.000Z',
          kind: 'consumption',
          meter_id: 7,
          total_wh: '2000',
        },
      ],
    });

    const monday = telemetry.labels[telemetry.labels.length - 1];
    expect(monday).toBe('2026-10-26');
    const last = telemetry.consumptionKwh[telemetry.consumptionKwh.length - 1];
    expect(last).toBe(3);
  });

  it('places today on the hour of that UTC day up to now', () => {
    const telemetry = assembleEnergyTelemetry({
      period: '1d',
      communityId: 2,
      configured: true,
      now,
      rows: [
        {
          bucket: '2026-10-29 15:00:00+00',
          kind: 'consumption',
          meter_id: 7,
          total_wh: '1500',
        },
      ],
    });

    // now is 18:00 UTC → hours 00..18 (19 points), no future hours.
    expect(telemetry.labels).toHaveLength(19);
    expect(telemetry.labels[0]).toBe('2026-10-29T00');
    expect(telemetry.labels[15]).toBe('2026-10-29T15');
    expect(telemetry.consumptionKwh[15]).toBe(1.5);
    expect(telemetry.consumptionKwh[14]).toBe(0);
  });

  it('buckets member-home 2m into this month and last month', () => {
    const telemetry = assembleEnergyTelemetry({
      period: '2m',
      communityId: 2,
      configured: true,
      now: new Date('2026-12-11T18:00:00.000Z'),
      rows: [
        {
          bucket: '2026-11-15T00:00:00.000Z',
          kind: 'consumption',
          meter_id: 1,
          total_wh: '13000',
        },
        {
          bucket: '2026-12-03T00:00:00.000Z',
          kind: 'consumption',
          meter_id: 1,
          total_wh: '4000',
        },
      ],
    });

    expect(telemetry.labels).toEqual(['2026-11', '2026-12']);
    expect(telemetry.consumptionKwh).toEqual([13, 4]);
    expect(telemetry.consumptionByMeter[0]?.valuesKwh).toEqual([13, 4]);
  });

  it('returns an enabled empty series when the period has no rows', () => {
    const telemetry = assembleEnergyTelemetry({
      period: '30d',
      communityId: 2,
      configured: true,
      rows: [],
    });
    expect(telemetry.enabled).toBe(true);
    expect(telemetry.dataFrom).toBeNull();
    expect(telemetry.consumptionByMeter).toEqual([]);
  });
});
