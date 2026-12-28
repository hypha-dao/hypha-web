import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  HyphaEnergyApiError,
  fetchHyphaEnergyMetricsTelemetry,
  isHyphaEnergyApiConfigured,
} from '../server/hypha-energy-api';

const WEEK_BODY = {
  kWh: { produced: 10, consumed: 8, imported: 1, exported: 3 },
  chart_data: [
    {
      date: '2026-12-11',
      production: 10,
      consumption: 8,
      import: 1,
      export: 3,
    },
  ],
};

describe('fetchHyphaEnergyMetricsTelemetry', () => {
  const previousKey = process.env.ENERGY_API_KEY;
  const previousBase = process.env.ENERGY_API_BASE_URL;

  beforeEach(() => {
    process.env.ENERGY_API_KEY = 'secret-sentinel';
    process.env.ENERGY_API_BASE_URL = 'https://api.hypha.energy';
  });

  afterEach(() => {
    if (previousKey === undefined) delete process.env.ENERGY_API_KEY;
    else process.env.ENERGY_API_KEY = previousKey;
    if (previousBase === undefined) delete process.env.ENERGY_API_BASE_URL;
    else process.env.ENERGY_API_BASE_URL = previousBase;
  });

  it('calls the community metrics endpoint with X-Api-Key', async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(
        'https://api.hypha.energy/v1/communities/2/metrics?period=7d',
      );
      const headers = new Headers(init?.headers);
      expect(headers.get('X-Api-Key')).toBe('secret-sentinel');
      expect(headers.get('X-Api-Key')).not.toBe('ENERGY_API_KEY');
      return new Response(JSON.stringify(WEEK_BODY), { status: 200 });
    });

    const telemetry = await fetchHyphaEnergyMetricsTelemetry({
      communityId: 2,
      period: '7d',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(telemetry.totals.producedKwh).toBe(10);
    expect(telemetry.labels).toEqual(['2026-12-11']);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('requests day metrics for 1d and 12w metrics for 12w', async () => {
    const fetchImpl = vi.fn(
      async (_url: string) =>
        new Response(
          JSON.stringify({
            chart_data: [
              {
                date: '2026-12-19T08:00:00.000Z',
                production: 1,
                consumption: 1,
              },
            ],
          }),
          { status: 200 },
        ),
    );

    await fetchHyphaEnergyMetricsTelemetry({
      communityId: 2,
      period: '1d',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain('period=day');

    await fetchHyphaEnergyMetricsTelemetry({
      communityId: 2,
      period: '12w',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(String(fetchImpl.mock.calls[1]?.[0])).toContain('period=12w');
  });

  it('requests rolling 12m metrics for 12m charts', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            chart_data: [{ date: '2026-01-01', production: 1, consumption: 1 }],
          }),
          { status: 200 },
        ),
    );

    await fetchHyphaEnergyMetricsTelemetry({
      communityId: 2,
      period: '12m',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain('period=12m');
  });

  it('requests 90d metrics for the 90-day chart', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            chart_data: [{ date: '2026-09-21', production: 1, consumption: 1 }],
          }),
          { status: 200 },
        ),
    );

    const telemetry = await fetchHyphaEnergyMetricsTelemetry({
      communityId: 2,
      period: '90d',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain('period=90d');
    expect(telemetry.labels).toEqual(['2026-09-21']);
  });

  it('passes a member wallet on the metrics query', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toContain('period=30d');
      expect(url).toContain(
        'member=0x1111111111111111111111111111111111111111',
      );
      return new Response(JSON.stringify(WEEK_BODY), { status: 200 });
    });

    await fetchHyphaEnergyMetricsTelemetry({
      communityId: 2,
      period: '30d',
      member: '0x1111111111111111111111111111111111111111',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
  });

  it('requests Hypha.API community 6 for Netherlands-001 factory 9', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toBe(
        'https://api.hypha.energy/v1/communities/6/metrics?period=7d',
      );
      return new Response(JSON.stringify(WEEK_BODY), { status: 200 });
    });

    const telemetry = await fetchHyphaEnergyMetricsTelemetry({
      communityId: 9,
      period: '7d',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(telemetry.communityId).toBe(9);
    expect(telemetry.totals.producedKwh).toBe(10);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('throws on a non-2xx metrics response', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 502 }));

    await expect(
      fetchHyphaEnergyMetricsTelemetry({
        communityId: 2,
        period: '7d',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toBeInstanceOf(HyphaEnergyApiError);
    await expect(
      fetchHyphaEnergyMetricsTelemetry({
        communityId: 2,
        period: '7d',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 502 });
  });

  it('reports the API as unconfigured without a key', () => {
    delete process.env.ENERGY_API_KEY;
    delete process.env.X_API_KEY;
    expect(isHyphaEnergyApiConfigured()).toBe(false);
  });
});
