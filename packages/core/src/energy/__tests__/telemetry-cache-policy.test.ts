import { describe, expect, it } from 'vitest';

import { isEnergyTelemetryCacheUsable } from '../server/telemetry-cache-policy';

describe('isEnergyTelemetryCacheUsable', () => {
  const now = new Date('2026-12-08T18:00:00.000Z');

  it('accepts disabled or empty payloads', () => {
    expect(
      isEnergyTelemetryCacheUsable(
        { enabled: false, period: '7d', dataTo: null },
        now,
      ),
    ).toBe(true);
    expect(
      isEnergyTelemetryCacheUsable(
        { enabled: true, period: '7d', dataTo: null },
        now,
      ),
    ).toBe(true);
  });

  it('accepts multi-day payloads up to one calendar day behind', () => {
    expect(
      isEnergyTelemetryCacheUsable(
        {
          enabled: true,
          period: '7d',
          dataTo: '2026-12-07T22:00:00.000Z',
        },
        now,
      ),
    ).toBe(true);
  });

  it('rejects multi-day payloads that end two or more days behind', () => {
    expect(
      isEnergyTelemetryCacheUsable(
        {
          enabled: true,
          period: '7d',
          dataTo: '2026-12-05T23:00:00.000Z',
        },
        now,
      ),
    ).toBe(false);
  });

  it('requires today payloads to land on the current UTC day', () => {
    expect(
      isEnergyTelemetryCacheUsable(
        {
          enabled: true,
          period: '1d',
          dataTo: '2026-12-08T10:00:00.000Z',
        },
        now,
      ),
    ).toBe(true);
    expect(
      isEnergyTelemetryCacheUsable(
        {
          enabled: true,
          period: '1d',
          dataTo: '2026-12-07T23:00:00.000Z',
        },
        now,
      ),
    ).toBe(false);
  });
});
