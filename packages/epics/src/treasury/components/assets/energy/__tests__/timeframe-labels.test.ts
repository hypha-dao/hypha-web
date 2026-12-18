import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildProductionSeries, timeframeLabels } from '../dummy-data';
import { energyAxisUnitForPeriod, formatEnergyAxisLabels } from '../format';

describe('timeframeLabels', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('labels today through the current UTC hour only, including spring-forward', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-08T15:00:00.000Z'));

    const labels = timeframeLabels('1d', 'en-GB');
    const utcHours = Array.from({ length: 16 }, (_, hour) =>
      new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
        hourCycle: 'h23',
      }).format(new Date(Date.UTC(2026, 2, 8, hour))),
    );

    expect(labels).toEqual(utcHours);
    expect(new Set(labels).size).toBe(16);
    expect(labels[0]).toBe('00:00');
    expect(labels[2]).toBe('02:00');
    expect(labels[3]).toBe('03:00');
    expect(labels.at(-1)).toBe('15:00');
  });

  it('caps placeholder 1d series to the same hour count as the labels', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-08T15:00:00.000Z'));

    const labels = timeframeLabels('1d', 'en-GB');
    const series = buildProductionSeries(['Solar'], '1d');

    expect(series.perSource[0]?.values).toHaveLength(labels.length);
    expect(series.consumption).toHaveLength(labels.length);
    expect(labels).toHaveLength(16);
  });
});

describe('formatEnergyAxisLabels', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps UTC day buckets on the same calendar date in late time zones', () => {
    vi.stubGlobal('navigator', {
      language: 'en-NZ',
      languages: ['en-NZ'],
    });

    const [label] = formatEnergyAxisLabels(['2026-03-05'], 'day');
    const utcLabel = new Intl.DateTimeFormat('en-NZ', {
      day: 'numeric',
      month: 'numeric',
      timeZone: 'UTC',
    }).format(new Date('2026-03-05T12:00:00.000Z'));
    const aucklandLabel = new Intl.DateTimeFormat('en-NZ', {
      day: 'numeric',
      month: 'numeric',
      timeZone: 'Pacific/Auckland',
    }).format(new Date('2026-03-05T12:00:00.000Z'));

    expect(label).toBe(utcLabel);
    expect(aucklandLabel).not.toBe(utcLabel);
  });

  it('formats calendar YTD month keys as short UTC month names', () => {
    vi.stubGlobal('navigator', {
      language: 'en-GB',
      languages: ['en-GB'],
    });

    expect(energyAxisUnitForPeriod('12m')).toBe('month');
    expect(energyAxisUnitForPeriod('2m')).toBe('month');
    const fmt = new Intl.DateTimeFormat('en-GB', {
      month: 'short',
      timeZone: 'UTC',
    });
    expect(formatEnergyAxisLabels(['2026-01', '2026-12'], 'month')).toEqual([
      fmt.format(new Date('2026-01-01T12:00:00.000Z')),
      fmt.format(new Date('2026-12-01T12:00:00.000Z')),
    ]);
  });
});
