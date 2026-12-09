import { afterEach, describe, expect, it, vi } from 'vitest';

import { timeframeLabels } from '../dummy-data';

describe('timeframeLabels', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('labels today as 24 distinct UTC hours, including the spring-forward hour', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-08T15:00:00.000Z'));

    const labels = timeframeLabels('1d', 'en-GB');
    const utcHours = Array.from({ length: 24 }, (_, hour) =>
      new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
        hourCycle: 'h23',
      }).format(new Date(Date.UTC(2026, 2, 8, hour))),
    );

    expect(labels).toEqual(utcHours);
    expect(new Set(labels).size).toBe(24);
    expect(labels[0]).toBe('00:00');
    expect(labels[2]).toBe('02:00');
    expect(labels[3]).toBe('03:00');
  });
});
