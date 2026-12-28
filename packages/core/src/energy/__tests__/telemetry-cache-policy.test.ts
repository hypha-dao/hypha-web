import { describe, expect, it } from 'vitest';

import {
  ENERGY_TELEMETRY_CACHE_MAX_SIZE,
  ENERGY_TELEMETRY_DAY_CACHE_MAX_SIZE,
  ENERGY_TELEMETRY_HISTORICAL_DAY_TTL_MS,
  ENERGY_TELEMETRY_RECENT_DAY_TTL_MS,
  energyTelemetrySwrCacheKey,
  isEnergyTelemetryCacheUsable,
  telemetryDayTtlMs,
} from '../server/telemetry-cache-policy';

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

  it('keeps a short TTL for today and yesterday and a long TTL for older days', () => {
    expect(telemetryDayTtlMs('2026-12-08', now)).toBe(
      ENERGY_TELEMETRY_RECENT_DAY_TTL_MS,
    );
    expect(telemetryDayTtlMs('2026-12-07', now)).toBe(
      ENERGY_TELEMETRY_RECENT_DAY_TTL_MS,
    );
    expect(telemetryDayTtlMs('2026-12-06', now)).toBe(
      ENERGY_TELEMETRY_HISTORICAL_DAY_TTL_MS,
    );
    expect(ENERGY_TELEMETRY_HISTORICAL_DAY_TTL_MS).toBeGreaterThan(
      ENERGY_TELEMETRY_RECENT_DAY_TTL_MS,
    );
  });

  it('caps assembled telemetry the same way as the day cache', () => {
    expect(ENERGY_TELEMETRY_CACHE_MAX_SIZE).toBe(
      ENERGY_TELEMETRY_DAY_CACHE_MAX_SIZE,
    );
    expect(ENERGY_TELEMETRY_CACHE_MAX_SIZE).toBeGreaterThan(0);
  });

  it('builds the shared space/home telemetry cache key', () => {
    expect(energyTelemetrySwrCacheKey(2, '2m')).toBe(
      'energy-telemetry:v9:2:2m',
    );
    expect(
      energyTelemetrySwrCacheKey(
        2,
        '30d',
        '0x1111111111111111111111111111111111111111',
      ),
    ).toBe(
      'energy-telemetry:v9:2:30d:m:0x1111111111111111111111111111111111111111',
    );
    expect(
      energyTelemetrySwrCacheKey(
        9,
        '7d',
        '0x1111111111111111111111111111111111111111',
        [1, 1, 11],
      ),
    ).toBe(
      'energy-telemetry:v9:9:7d:m:0x1111111111111111111111111111111111111111:d:1,11',
    );
    expect(energyTelemetrySwrCacheKey(9, '7d', null, [1])).toBe(
      'energy-telemetry:v9:9:7d:d:1',
    );
    expect(energyTelemetrySwrCacheKey(9, '7d')).toBe(
      'energy-telemetry:v9:9:7d',
    );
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
