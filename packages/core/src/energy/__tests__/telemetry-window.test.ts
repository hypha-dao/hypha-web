import { describe, expect, it } from 'vitest';

import {
  emptyDaysAfterLatest,
  missingTelemetryRange,
  storeTelemetryRowsByDay,
  telemetryDaysNewestFirst,
  telemetryPeriodDayKeys,
  utcDayKey,
  utcDayKeysInRange,
} from '../server/telemetry-window';

describe('telemetry window helpers', () => {
  it('covers only the current UTC day for today', () => {
    expect(
      telemetryPeriodDayKeys('1d', new Date('2026-10-29T15:00:00.000Z')),
    ).toEqual(['2026-10-29']);
  });

  it('lists about two months of UTC days for the member-home period', () => {
    const now = new Date('2026-12-11T18:00:00.000Z');
    const twoMonths = telemetryPeriodDayKeys('2m', now);
    const twelveMonths = telemetryPeriodDayKeys('12m', now);
    expect(twoMonths[0]).toBe('2026-10-11');
    expect(twoMonths.at(-1)).toBe('2026-12-11');
    expect(twoMonths).toHaveLength(62);
    expect(twelveMonths).toHaveLength(366);
  });

  it('lists inclusive UTC days for a 7d period', () => {
    const keys = telemetryPeriodDayKeys(
      '7d',
      new Date('2026-10-29T15:00:00.000Z'),
    );
    expect(keys[0]).toBe('2026-10-22');
    expect(keys.at(-1)).toBe('2026-10-29');
    expect(keys).toHaveLength(8);
  });

  it('plans one Azure range for the missing tail after a 7d fill', () => {
    const needed = telemetryPeriodDayKeys(
      '30d',
      new Date('2026-10-29T15:00:00.000Z'),
    );
    const cached = new Set(
      telemetryPeriodDayKeys('7d', new Date('2026-10-29T15:00:00.000Z')),
    );
    const missing = missingTelemetryRange(needed, cached);
    expect(missing).toEqual({
      from: new Date('2026-09-29T00:00:00.000Z'),
      to: new Date('2026-10-22T00:00:00.000Z'),
    });
  });

  it('returns null when every needed day is cached', () => {
    const days = ['2026-10-28', '2026-10-29'];
    expect(missingTelemetryRange(days, days)).toBeNull();
  });

  it('stores fetched rows by UTC day and fills empty days', () => {
    const stored = new Map<string, { bucket: string }[]>();
    storeTelemetryRowsByDay(
      [
        {
          bucket: '2026-10-28 00:00:00+00',
          kind: 'consumption',
          meter_id: 7,
          total_wh: '1000',
        },
      ],
      (day, rows) => stored.set(day, rows),
      utcDayKeysInRange(
        new Date('2026-10-28T00:00:00.000Z'),
        new Date('2026-10-30T00:00:00.000Z'),
      ),
    );

    expect([...stored.keys()]).toEqual(['2026-10-28', '2026-10-29']);
    expect(stored.get('2026-10-28')).toHaveLength(1);
    expect(stored.get('2026-10-29')).toEqual([]);
    expect(utcDayKey(new Date('2026-10-28T23:59:59.000Z'))).toBe('2026-10-28');
  });

  it('skips days after the latest reading so trailing empty days are not scanned', () => {
    const days = telemetryPeriodDayKeys(
      '7d',
      new Date('2026-12-09T12:00:00.000Z'),
    );
    expect(
      emptyDaysAfterLatest(days, new Date('2026-12-05T23:00:00.000Z')),
    ).toEqual(['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09']);
  });

  it('treats the whole window as empty when ingest has never written a row', () => {
    expect(emptyDaysAfterLatest(['2026-12-08', '2026-12-09'], null)).toEqual([
      '2026-12-08',
      '2026-12-09',
    ]);
  });

  it('fills newest days first so a lagging community paints recent readings', () => {
    expect(
      telemetryDaysNewestFirst(['2026-12-02', '2026-12-05', '2026-12-04']),
    ).toEqual(['2026-12-05', '2026-12-04', '2026-12-02']);
  });
});
