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
  ENERGY_TELEMETRY_CACHE_MAX_SIZE,
  ENERGY_TELEMETRY_DAY_CACHE_MAX_SIZE,
  ENERGY_TELEMETRY_HISTORICAL_DAY_TTL_MS,
  ENERGY_TELEMETRY_LATEST_TTL_MS,
  ENERGY_TELEMETRY_RECENT_DAY_TTL_MS,
  clearEnergyTelemetryCache,
  fetchEnergyTelemetry,
  isTransientEnergyTelemetryError,
  peekEnergyTelemetryCacheSize,
  peekEnergyTelemetryDay,
  peekEnergyTelemetryLatest,
} from '../server/telemetry-queries';
import { HyphaEnergyApiError } from '../server/hypha-energy-api';

const NOW = new Date('2026-12-11T18:00:00.000Z');
const LATEST = new Date('2026-12-11T12:00:00.000Z');

const LIVE_HYPHA_API_COMMUNITIES = [
  { id: 2, factoryCommunityId: 2 },
  { id: 8, factoryCommunityId: 7 },
  { id: 7, factoryCommunityId: 8 },
  { id: 6, factoryCommunityId: 9 },
];

function isCommunitiesCatalogUrl(url: string) {
  try {
    return new URL(url).pathname.replace(/\/$/, '') === '/v1/communities';
  } catch {
    return false;
  }
}

function metricsUrls(fetchImpl: { mock: { calls: unknown[][] } }): string[] {
  return fetchImpl.mock.calls
    .map((call) => String(call[0]))
    .filter((url) => url.includes('/metrics'));
}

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
  const previousEnergyApiKey = process.env.ENERGY_API_KEY;
  const previousFallbackApiKey = process.env.X_API_KEY;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    configureEnergyDb();
    delete process.env.ENERGY_API_KEY;
    delete process.env.X_API_KEY;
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
    if (previousEnergyApiKey === undefined) delete process.env.ENERGY_API_KEY;
    else process.env.ENERGY_API_KEY = previousEnergyApiKey;
    if (previousFallbackApiKey === undefined) delete process.env.X_API_KEY;
    else process.env.X_API_KEY = previousFallbackApiKey;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('caches max(interval_start) per community and coalesces in-flight lookups', async () => {
    const [first, second] = await Promise.all([
      fetchEnergyTelemetry({ communityId: 7, period: '1d' }),
      fetchEnergyTelemetry({ communityId: 7, period: '1d' }),
    ]);
    expect(first.communityId).toBe(7);
    expect(first.provider).toBe('azure');
    expect(second.communityId).toBe(7);
    expect(latestQueryCount()).toBe(1);
    expect(peekEnergyTelemetryLatest(7)?.toISOString()).toBe(
      LATEST.toISOString(),
    );

    await fetchEnergyTelemetry({ communityId: 7, period: '1d' });
    expect(latestQueryCount()).toBe(1);

    await fetchEnergyTelemetry({ communityId: 8, period: '1d' });
    expect(latestQueryCount()).toBe(2);

    vi.advanceTimersByTime(ENERGY_TELEMETRY_LATEST_TTL_MS + 1);
    await fetchEnergyTelemetry({ communityId: 7, period: '1d' });
    expect(latestQueryCount()).toBe(3);
  });

  it('keeps historical UTC days longer than today and yesterday', async () => {
    await fetchEnergyTelemetry({ communityId: 7, period: '7d' });
    expect(peekEnergyTelemetryDay(7, '2026-12-05')).toEqual([]);
    expect(peekEnergyTelemetryDay(7, '2026-12-11')).toEqual([]);
    const firstWindowDays = windowDays();
    expect(firstWindowDays).toContain('2026-12-05');
    expect(firstWindowDays).toContain('2026-12-11');

    pg.query.mockClear();
    vi.advanceTimersByTime(ENERGY_TELEMETRY_RECENT_DAY_TTL_MS + 1);
    expect(peekEnergyTelemetryDay(7, '2026-12-05')).toEqual([]);
    expect(peekEnergyTelemetryDay(7, '2026-12-11')).toBeUndefined();

    await fetchEnergyTelemetry({ communityId: 7, period: '7d' });
    const refreshed = windowDays();
    expect(refreshed).toContain('2026-12-11');
    expect(refreshed).toContain('2026-12-10');
    expect(refreshed).not.toContain('2026-12-05');
    expect(ENERGY_TELEMETRY_HISTORICAL_DAY_TTL_MS).toBeGreaterThan(
      ENERGY_TELEMETRY_RECENT_DAY_TTL_MS,
    );
  });

  it('does not query interval_readings for Ponta community 2', async () => {
    process.env.ENERGY_API_KEY = 'secret-sentinel';
    const metricsBody = JSON.stringify({
      kWh: { produced: 1, consumed: 1 },
      chart_data: [{ date: '2026-12-11', production: 1, consumption: 1 }],
    });
    const fetchImpl = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (isCommunitiesCatalogUrl(url)) {
          return new Response(JSON.stringify(LIVE_HYPHA_API_COMMUNITIES), {
            status: 200,
          });
        }
        return new Response(metricsBody, { status: 200 });
      });

    const telemetry = await fetchEnergyTelemetry({
      communityId: 2,
      period: '7d',
    });

    expect(telemetry.communityId).toBe(2);
    expect(telemetry.provider).toBe('hypha-api');
    expect(telemetry.totals.producedKwh).toBe(1);
    expect(latestQueryCount()).toBe(0);
    expect(windowDays()).toEqual([]);
    expect(metricsUrls(fetchImpl)[0]).toContain(
      '/v1/communities/2/metrics?period=7d',
    );

    await fetchEnergyTelemetry({ communityId: 2, period: '1d' });
    expect(metricsUrls(fetchImpl)[1]).toContain('period=day');
    await fetchEnergyTelemetry({ communityId: 2, period: '12w' });
    expect(metricsUrls(fetchImpl)[2]).toContain('period=12w');

    fetchImpl.mockClear();
    await fetchEnergyTelemetry({ communityId: 2, period: '90d' });
    expect(metricsUrls(fetchImpl)[0]).toContain('period=90d');
    expect(latestQueryCount()).toBe(0);
    expect(windowDays()).toEqual([]);
    fetchImpl.mockRestore();
    delete process.env.ENERGY_API_KEY;
  });

  it('does not query interval_readings for Netherlands-001 factory 9', async () => {
    process.env.ENERGY_API_KEY = 'secret-sentinel';
    const metricsBody = JSON.stringify({
      kWh: { produced: 0, consumed: 4.5 },
      chart_data: [{ date: '2026-12-11', production: 0, consumption: 4.5 }],
    });
    const fetchImpl = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (isCommunitiesCatalogUrl(url)) {
          return new Response(JSON.stringify(LIVE_HYPHA_API_COMMUNITIES), {
            status: 200,
          });
        }
        return new Response(metricsBody, { status: 200 });
      });

    const telemetry = await fetchEnergyTelemetry({
      communityId: 9,
      period: '7d',
    });

    expect(telemetry.communityId).toBe(9);
    expect(telemetry.provider).toBe('hypha-api');
    expect(telemetry.totals.consumedKwh).toBe(4.5);
    expect(latestQueryCount()).toBe(0);
    expect(windowDays()).toEqual([]);
    expect(metricsUrls(fetchImpl)[0]).toContain(
      '/v1/communities/6/metrics?period=7d',
    );
    expect(metricsUrls(fetchImpl)[0]).not.toContain(
      '/v1/communities/9/metrics',
    );

    fetchImpl.mockRestore();
    delete process.env.ENERGY_API_KEY;
  });

  it('fetches per-user metrics for a Hypha.API member and caches /users', async () => {
    process.env.ENERGY_API_KEY = 'secret-sentinel';
    const sofiaId = 'fd314bbf-e453-45fb-8ca5-04c95e4bcdb8';
    const alexId = '66230d13-baf9-4927-b951-9b44621116d7';
    const usersBody = JSON.stringify([
      {
        id: sofiaId,
        fullName: 'Sofia Costa',
        meterId: 1,
        walletAddress: '0x1E7333eBEFa2CBd17b06AE2d88008Af914750732',
      },
      {
        id: alexId,
        fullName: 'Alex Prate',
        meterId: 11,
        walletAddress: null,
      },
    ]);
    const userMetrics = (userId: string, kwh: number) =>
      JSON.stringify({
        userId,
        consumptionStatus: 'measured',
        collectiveSummary: { totalConsumptionKwh: 8 },
        chartData: [
          {
            bucketStart: '2026-12-11T00:00:00+00:00',
            collectiveConsumption: 8,
            memberConsumption: kwh,
            hasMemberConsumption: true,
          },
        ],
      });
    const fetchImpl = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (isCommunitiesCatalogUrl(url)) {
          return new Response(JSON.stringify(LIVE_HYPHA_API_COMMUNITIES), {
            status: 200,
          });
        }
        if (url.endsWith('/v1/communities/2/users')) {
          return new Response(usersBody, { status: 200 });
        }
        if (url.includes(`/users/${sofiaId}/metrics`)) {
          return new Response(userMetrics(sofiaId, 3.25), { status: 200 });
        }
        if (url.includes(`/users/${alexId}/metrics`)) {
          return new Response(userMetrics(alexId, 1.5), { status: 200 });
        }
        return new Response('unexpected', { status: 500 });
      });

    const sofia = await fetchEnergyTelemetry({
      communityId: 2,
      period: '30d',
      member: '0x1E7333eBEFa2CBd17b06AE2d88008Af914750732',
      deviceIds: [1],
    });
    const alex = await fetchEnergyTelemetry({
      communityId: 2,
      period: '30d',
      member: '0x1111111111111111111111111111111111111111',
      deviceIds: [11],
    });

    expect(sofia.provider).toBe('hypha-api');
    expect(sofia.memberConsumptionKwh).toEqual([3.25]);
    expect(alex.memberConsumptionKwh).toEqual([1.5]);
    expect(
      fetchImpl.mock.calls.filter(([url]) =>
        String(url).endsWith('/v1/communities/2/users'),
      ),
    ).toHaveLength(1);
    expect(
      fetchImpl.mock.calls.filter(
        ([url]) =>
          String(url).includes('/users/') && String(url).includes('/metrics'),
      ),
    ).toHaveLength(2);
    expect(latestQueryCount()).toBe(0);

    fetchImpl.mockRestore();
    delete process.env.ENERGY_API_KEY;
  });

  it('still queries Azure interval_readings for factory community 6', async () => {
    process.env.ENERGY_API_KEY = 'secret-sentinel';
    const fetchImpl = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (isCommunitiesCatalogUrl(url)) {
          return new Response(JSON.stringify(LIVE_HYPHA_API_COMMUNITIES), {
            status: 200,
          });
        }
        return new Response('unexpected metrics', { status: 500 });
      });

    const telemetry = await fetchEnergyTelemetry({
      communityId: 6,
      period: '1d',
    });

    expect(telemetry.communityId).toBe(6);
    expect(telemetry.provider).toBe('azure');
    expect(latestQueryCount()).toBe(1);
    expect(metricsUrls(fetchImpl)).toEqual([]);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain('/v1/communities');
    expect(String(fetchImpl.mock.calls[0]?.[0])).not.toContain('/metrics');

    fetchImpl.mockRestore();
    delete process.env.ENERGY_API_KEY;
  });

  it('does not query interval_readings for Wateringse Veld factory 7 or Viseu factory 8', async () => {
    process.env.ENERGY_API_KEY = 'secret-sentinel';
    const metricsBody = JSON.stringify({
      kWh: { produced: 3, consumed: 1 },
      chart_data: [{ date: '2026-12-11', production: 3, consumption: 1 }],
    });
    const fetchImpl = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (isCommunitiesCatalogUrl(url)) {
          return new Response(JSON.stringify(LIVE_HYPHA_API_COMMUNITIES), {
            status: 200,
          });
        }
        return new Response(metricsBody, { status: 200 });
      });

    const wateringse = await fetchEnergyTelemetry({
      communityId: 7,
      period: '7d',
    });
    const viseu = await fetchEnergyTelemetry({
      communityId: 8,
      period: '7d',
    });

    expect(wateringse.provider).toBe('hypha-api');
    expect(viseu.provider).toBe('hypha-api');
    expect(wateringse.communityId).toBe(7);
    expect(viseu.communityId).toBe(8);
    expect(latestQueryCount()).toBe(0);
    expect(metricsUrls(fetchImpl)).toEqual([
      expect.stringContaining('/v1/communities/8/metrics?period=7d'),
      expect.stringContaining('/v1/communities/7/metrics?period=7d'),
    ]);

    fetchImpl.mockRestore();
    delete process.env.ENERGY_API_KEY;
  });

  it('fetches per-user metrics for Wateringse Veld using Hypha.API community 8', async () => {
    process.env.ENERGY_API_KEY = 'secret-sentinel';
    const sofiaId = 'fd314bbf-e453-45fb-8ca5-04c95e4bcdb8';
    const fetchImpl = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (isCommunitiesCatalogUrl(url)) {
          return new Response(JSON.stringify(LIVE_HYPHA_API_COMMUNITIES), {
            status: 200,
          });
        }
        if (url.endsWith('/v1/communities/8/users')) {
          return new Response(
            JSON.stringify([
              {
                id: sofiaId,
                fullName: 'Sofia Costa',
                meterId: 1,
                walletAddress: '0x1E7333eBEFa2CBd17b06AE2d88008Af914750732',
              },
            ]),
            { status: 200 },
          );
        }
        if (url.includes(`/v1/communities/8/users/${sofiaId}/metrics`)) {
          return new Response(
            JSON.stringify({
              userId: sofiaId,
              consumptionStatus: 'measured',
              collectiveSummary: { totalConsumptionKwh: 8 },
              chartData: [
                {
                  bucketStart: '2026-12-11T00:00:00+00:00',
                  collectiveConsumption: 8,
                  memberConsumption: 3.25,
                  hasMemberConsumption: true,
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response('unexpected', { status: 500 });
      });

    const telemetry = await fetchEnergyTelemetry({
      communityId: 7,
      period: '30d',
      member: '0x1E7333eBEFa2CBd17b06AE2d88008Af914750732',
      deviceIds: [1],
    });

    expect(telemetry.provider).toBe('hypha-api');
    expect(telemetry.communityId).toBe(7);
    expect(telemetry.memberConsumptionKwh).toEqual([3.25]);
    expect(metricsUrls(fetchImpl)).toEqual([
      expect.stringContaining(
        `/v1/communities/8/users/${sofiaId}/metrics?period=30d`,
      ),
    ]);
    expect(latestQueryCount()).toBe(0);

    fetchImpl.mockRestore();
    delete process.env.ENERGY_API_KEY;
  });

  it('routes factoryCommunityId 0 through Hypha.API when the catalog links it', async () => {
    process.env.ENERGY_API_KEY = 'secret-sentinel';
    const fetchImpl = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (isCommunitiesCatalogUrl(url)) {
          return new Response(
            JSON.stringify([{ id: 10, factoryCommunityId: 0 }]),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            kWh: { produced: 1, consumed: 1 },
            chart_data: [{ date: '2026-12-11', production: 1, consumption: 1 }],
          }),
          { status: 200 },
        );
      });

    const telemetry = await fetchEnergyTelemetry({
      communityId: 0,
      period: '7d',
    });

    expect(telemetry.provider).toBe('hypha-api');
    expect(telemetry.communityId).toBe(0);
    expect(metricsUrls(fetchImpl)[0]).toContain(
      '/v1/communities/10/metrics?period=7d',
    );
    expect(latestQueryCount()).toBe(0);

    fetchImpl.mockRestore();
    delete process.env.ENERGY_API_KEY;
  });

  it('keeps the caller-supplied Hypha.API id when the catalog mapping changes', async () => {
    process.env.ENERGY_API_KEY = 'secret-sentinel';
    const fetchImpl = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (isCommunitiesCatalogUrl(url)) {
          return new Response(
            JSON.stringify([{ id: 99, factoryCommunityId: 7 }]),
            { status: 200 },
          );
        }
        if (url.includes('/v1/communities/8/metrics')) {
          return new Response(
            JSON.stringify({
              kWh: { produced: 3, consumed: 1 },
              chart_data: [
                { date: '2026-12-11', production: 3, consumption: 1 },
              ],
            }),
            { status: 200 },
          );
        }
        throw new Error(`must not use the refreshed catalog id: ${url}`);
      });

    const telemetry = await fetchEnergyTelemetry({
      communityId: 7,
      period: '7d',
      apiCommunityId: 8,
    });

    expect(telemetry.provider).toBe('hypha-api');
    expect(telemetry.communityId).toBe(7);
    expect(telemetry.totals.producedKwh).toBe(3);
    expect(metricsUrls(fetchImpl)).toEqual([
      expect.stringContaining('/v1/communities/8/metrics?period=7d'),
    ]);
    expect(latestQueryCount()).toBe(0);

    fetchImpl.mockRestore();
    delete process.env.ENERGY_API_KEY;
  });

  it('routes to Azure when the caller passes apiCommunityId null despite a catalog link', async () => {
    process.env.ENERGY_API_KEY = 'secret-sentinel';
    const fetchImpl = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        throw new Error(`Hypha.API must not run: ${String(input)}`);
      });

    const telemetry = await fetchEnergyTelemetry({
      communityId: 7,
      period: '1d',
      apiCommunityId: null,
    });

    expect(telemetry.communityId).toBe(7);
    expect(telemetry.provider).toBe('azure');
    expect(latestQueryCount()).toBe(1);
    expect(fetchImpl).not.toHaveBeenCalled();

    fetchImpl.mockRestore();
    delete process.env.ENERGY_API_KEY;
  });

  it('does not fall back to Azure when Ponta has no ENERGY_API_KEY', async () => {
    delete process.env.ENERGY_API_KEY;
    delete process.env.X_API_KEY;
    const telemetry = await fetchEnergyTelemetry({
      communityId: 2,
      period: '30d',
    });
    expect(telemetry.communityId).toBe(2);
    expect(telemetry.configured).toBe(false);
    expect(latestQueryCount()).toBe(0);
  });

  it('does not fall back to Azure when Netherlands-001 has no ENERGY_API_KEY', async () => {
    delete process.env.ENERGY_API_KEY;
    delete process.env.X_API_KEY;
    const telemetry = await fetchEnergyTelemetry({
      communityId: 9,
      period: '30d',
    });
    expect(telemetry.communityId).toBe(9);
    expect(telemetry.provider).toBe('hypha-api');
    expect(telemetry.configured).toBe(false);
    expect(latestQueryCount()).toBe(0);
  });

  it('evicts oldest assembled telemetry when the cache hits maxSize', async () => {
    process.env.ENERGY_API_KEY = 'secret-sentinel';
    const metricsBody = JSON.stringify({
      kWh: { produced: 1, consumed: 1 },
      chart_data: [{ date: '2026-12-11', production: 1, consumption: 1 }],
    });
    const fetchImpl = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (isCommunitiesCatalogUrl(url)) {
          return new Response(JSON.stringify(LIVE_HYPHA_API_COMMUNITIES), {
            status: 200,
          });
        }
        return new Response(metricsBody, { status: 200 });
      });

    expect(ENERGY_TELEMETRY_CACHE_MAX_SIZE).toBe(
      ENERGY_TELEMETRY_DAY_CACHE_MAX_SIZE,
    );

    for (let index = 0; index < ENERGY_TELEMETRY_CACHE_MAX_SIZE + 1; index++) {
      await fetchEnergyTelemetry({
        communityId: 2,
        period: '7d',
        member: `0x${(index + 1).toString(16).padStart(40, '0')}`,
      });
    }

    expect(peekEnergyTelemetryCacheSize()).toBe(
      ENERGY_TELEMETRY_CACHE_MAX_SIZE,
    );
    fetchImpl.mockRestore();
    delete process.env.ENERGY_API_KEY;
  }, 30_000);

  it('retries Hypha.API 5xx and timeouts as transient telemetry errors', () => {
    expect(
      isTransientEnergyTelemetryError(
        new HyphaEnergyApiError('Hypha energy metrics failed: 502', 502),
      ),
    ).toBe(true);
    expect(
      isTransientEnergyTelemetryError(
        new HyphaEnergyApiError('Hypha energy metrics timed out'),
      ),
    ).toBe(true);
    expect(
      isTransientEnergyTelemetryError(
        new HyphaEnergyApiError('Hypha energy metrics failed: 401', 401),
      ),
    ).toBe(false);
  });
});
