import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const pg = vi.hoisted(() => {
  const query = vi.fn();
  const release = vi.fn();
  const connect = vi.fn(async () => ({ query, release }));
  class Pool {
    connect = connect;
    on() {}
  }
  return { query, connect, release, Pool };
});

vi.mock('pg', () => ({
  Pool: pg.Pool,
}));

import {
  ENERGY_TELEMETRY_HISTORICAL_DAY_TTL_MS,
  ENERGY_TELEMETRY_LATEST_TTL_MS,
  ENERGY_TELEMETRY_RECENT_DAY_TTL_MS,
  clearEnergyTelemetryCache,
  fetchEnergyTelemetry,
  peekEnergyTelemetryDay,
  peekEnergyTelemetryLatest,
} from '../server/telemetry-queries';

const NOW = new Date('2026-12-11T18:00:00.000Z');
const LATEST = new Date('2026-12-11T12:00:00.000Z');

function configureEnergyDb() {
  process.env.ENERGY_DB_HOST = 'azure.example';
  process.env.ENERGY_DB_DATABASE = 'v2_vpp';
  process.env.ENERGY_DB_USER = 'v2_vpp';
  process.env.ENERGY_DB_PASSWORD = 'secret-sentinel';
}

function isLatestSql(sql: string) {
  return sql.includes('select max(interval_start) as latest');
}

function isWindowSql(sql: string) {
  return sql.includes('date_trunc(') && sql.includes('interval_readings');
}

function latestQueryCount() {
  return pg.query.mock.calls.filter(([sql]) => isLatestSql(String(sql))).length;
}

function windowDays() {
  return pg.query.mock.calls
    .filter(([sql]) => isWindowSql(String(sql)))
    .map(([, params]) => {
      const from = params[1] as Date;
      return from.toISOString().slice(0, 10);
    });
}

describe('energy telemetry Azure query cache', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    configureEnergyDb();
    clearEnergyTelemetryCache();
    pg.query.mockReset();
    pg.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('statement_timeout')) {
        return { rows: [], rowCount: 0 };
      }
      if (isLatestSql(String(sql))) {
        return { rows: [{ latest: LATEST }], rowCount: 1 };
      }
      if (isWindowSql(String(sql))) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    });
  });

  afterEach(() => {
    clearEnergyTelemetryCache();
    vi.useRealTimers();
  });

  it('caches max(interval_start) per community and coalesces in-flight lookups', async () => {
    const [first, second] = await Promise.all([
      fetchEnergyTelemetry({ communityId: 2, period: '1d' }),
      fetchEnergyTelemetry({ communityId: 2, period: '1d' }),
    ]);
    expect(first.communityId).toBe(2);
    expect(second.communityId).toBe(2);
    expect(latestQueryCount()).toBe(1);
    expect(peekEnergyTelemetryLatest(2)?.toISOString()).toBe(
      LATEST.toISOString(),
    );

    await fetchEnergyTelemetry({ communityId: 2, period: '1d' });
    expect(latestQueryCount()).toBe(1);

    await fetchEnergyTelemetry({ communityId: 7, period: '1d' });
    expect(latestQueryCount()).toBe(2);

    vi.advanceTimersByTime(ENERGY_TELEMETRY_LATEST_TTL_MS + 1);
    await fetchEnergyTelemetry({ communityId: 2, period: '1d' });
    expect(latestQueryCount()).toBe(3);
  });

  it('keeps historical UTC days longer than today and yesterday', async () => {
    await fetchEnergyTelemetry({ communityId: 2, period: '7d' });
    expect(peekEnergyTelemetryDay(2, '2026-12-05')).toEqual([]);
    expect(peekEnergyTelemetryDay(2, '2026-12-11')).toEqual([]);
    const firstWindowDays = windowDays();
    expect(firstWindowDays).toContain('2026-12-05');
    expect(firstWindowDays).toContain('2026-12-11');

    pg.query.mockClear();
    vi.advanceTimersByTime(ENERGY_TELEMETRY_RECENT_DAY_TTL_MS + 1);
    expect(peekEnergyTelemetryDay(2, '2026-12-05')).toEqual([]);
    expect(peekEnergyTelemetryDay(2, '2026-12-11')).toBeUndefined();

    await fetchEnergyTelemetry({ communityId: 2, period: '7d' });
    const refreshed = windowDays();
    expect(refreshed).toContain('2026-12-11');
    expect(refreshed).toContain('2026-12-10');
    expect(refreshed).not.toContain('2026-12-05');
    expect(ENERGY_TELEMETRY_HISTORICAL_DAY_TTL_MS).toBeGreaterThan(
      ENERGY_TELEMETRY_RECENT_DAY_TTL_MS,
    );
  });
});
