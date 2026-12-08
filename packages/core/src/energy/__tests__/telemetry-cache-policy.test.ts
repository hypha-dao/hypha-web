import { describe, expect, it } from 'vitest';

import { isEnergyTelemetryCacheUsable } from '../server/telemetry-cache-policy';

/**
 * Lagging `dataTo` must still be cacheable — rejecting it caused every
 * preview/production hit to cold-scan Azure and time out into example charts.
 */
describe('isEnergyTelemetryCacheUsable', () => {
  const now = new Date('2026-12-08T18:00:00.000Z');

  it('accepts multi-day payloads even when readings lag several days', () => {
    expect(
      isEnergyTelemetryCacheUsable(
        {
          enabled: true,
          period: '7d',
          dataTo: '2026-12-05T23:00:00.000Z',
        },
        now,
      ),
    ).toBe(true);
  });

  it('accepts today payloads that only cover earlier hours', () => {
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
  });

  it('rejects only clearly corrupt timestamps', () => {
    expect(
      isEnergyTelemetryCacheUsable(
        {
          enabled: true,
          period: '7d',
          dataTo: 'not-a-date',
        },
        now,
      ),
    ).toBe(false);
  });
});
