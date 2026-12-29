import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  HYPHA_API_COMMUNITIES_CACHE_TTL_MS,
  HYPHA_API_COMMUNITIES_FOREGROUND_WAIT_MS,
  HyphaEnergyApiError,
  clearHyphaEnergyApiCache,
  fetchHyphaEnergyMetricsTelemetry,
  isHyphaEnergyApiConfigured,
  resolveHyphaApiCommunityId,
} from '../server/hypha-energy-api';

const LIVE_HYPHA_API_COMMUNITIES = [
  { id: 2, factoryCommunityId: 2, name: 'Ponta do Sol Energy Community' },
  {
    id: 8,
    factoryCommunityId: 7,
    name: 'Energiecommunity Wateringse Veld',
  },
  { id: 7, factoryCommunityId: 8, name: 'Viseu-001' },
  { id: 6, factoryCommunityId: 9, name: 'Netherlands-001' },
];

function isCommunitiesCatalogUrl(url: string) {
  try {
    return new URL(url).pathname.replace(/\/$/, '') === '/v1/communities';
  } catch {
    return false;
  }
}

function catalogThen(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (isCommunitiesCatalogUrl(String(url))) {
      return new Response(JSON.stringify(LIVE_HYPHA_API_COMMUNITIES), {
        status: 200,
      });
    }
    return handler(String(url), init);
  });
}

function metricsUrls(fetchImpl: { mock: { calls: unknown[][] } }): string[] {
  return fetchImpl.mock.calls
    .map((call) => String(call[0]))
    .filter((url) => url.includes('/metrics'));
}

const SOFIA_ID = 'fd314bbf-e453-45fb-8ca5-04c95e4bcdb8';
const SOFIA_WALLET = '0x1E7333eBEFa2CBd17b06AE2d88008Af914750732';
const ALEX_ID = '66230d13-baf9-4927-b951-9b44621116d7';

const USERS_BODY = [
  {
    id: SOFIA_ID,
    fullName: 'Sofia Costa',
    meterId: 1,
    walletAddress: SOFIA_WALLET,
  },
  {
    id: ALEX_ID,
    fullName: 'Alex Prate',
    meterId: 11,
    walletAddress: null,
  },
];

const USER_METRICS_BODY = {
  userId: SOFIA_ID,
  communityId: 2,
  consumptionStatus: 'measured',
  period: '30d',
  unit: 'kWh',
  collectiveSummary: {
    totalProductionKwh: 10,
    totalConsumptionKwh: 8,
  },
  chartData: [
    {
      bucketStart: '2026-11-29T00:00:00+00:00',
      collectiveProduction: 10,
      collectiveConsumption: 8,
      memberConsumption: 3.25,
      hasMemberConsumption: true,
    },
  ],
};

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
    clearHyphaEnergyApiCache();
  });

  afterEach(() => {
    clearHyphaEnergyApiCache();
    if (previousKey === undefined) delete process.env.ENERGY_API_KEY;
    else process.env.ENERGY_API_KEY = previousKey;
    if (previousBase === undefined) delete process.env.ENERGY_API_BASE_URL;
    else process.env.ENERGY_API_BASE_URL = previousBase;
    vi.useRealTimers();
  });

  it('calls the community metrics endpoint with X-Api-Key', async () => {
    const fetchImpl = catalogThen(async (url, init) => {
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
    expect(metricsUrls(fetchImpl)).toEqual([
      'https://api.hypha.energy/v1/communities/2/metrics?period=7d',
    ]);
  });

  it('requests day metrics for 1d and 12w metrics for 12w', async () => {
    const fetchImpl = catalogThen(
      async () =>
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
    expect(metricsUrls(fetchImpl)[0]).toContain('period=day');

    await fetchHyphaEnergyMetricsTelemetry({
      communityId: 2,
      period: '12w',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(metricsUrls(fetchImpl)[1]).toContain('period=12w');
  });

  it('requests rolling 12m metrics for 12m charts', async () => {
    const fetchImpl = catalogThen(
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

    expect(metricsUrls(fetchImpl)[0]).toContain('period=12m');
  });

  it('requests 90d metrics for the 90-day chart', async () => {
    const fetchImpl = catalogThen(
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

    expect(metricsUrls(fetchImpl)).toHaveLength(1);
    expect(metricsUrls(fetchImpl)[0]).toContain('period=90d');
    expect(telemetry.labels).toEqual(['2026-09-21']);
  });

  it('resolves a member via /users then fetches per-user metrics', async () => {
    const fetchImpl = catalogThen(async (url) => {
      if (url.endsWith('/v1/communities/2/users')) {
        return new Response(JSON.stringify(USERS_BODY), { status: 200 });
      }
      expect(url).toBe(
        `https://api.hypha.energy/v1/communities/2/users/${SOFIA_ID}/metrics?period=30d`,
      );
      return new Response(JSON.stringify(USER_METRICS_BODY), { status: 200 });
    });

    const telemetry = await fetchHyphaEnergyMetricsTelemetry({
      communityId: 2,
      period: '30d',
      member: SOFIA_WALLET,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(fetchImpl.mock.calls.map((call) => String(call[0]))).toContain(
      'https://api.hypha.energy/v1/communities/2/users',
    );
    expect(metricsUrls(fetchImpl)).toEqual([
      `https://api.hypha.energy/v1/communities/2/users/${SOFIA_ID}/metrics?period=30d`,
    ]);
    expect(telemetry.memberConsumptionKwh).toEqual([3.25]);
    expect(telemetry.memberScope).toBe(SOFIA_WALLET.toLowerCase());
    expect(telemetry.consumptionByMeter).toEqual([]);
  });

  it('matches a user with a null wallet by on-chain meter id', async () => {
    const fetchImpl = catalogThen(async (url) => {
      if (url.endsWith('/users')) {
        return new Response(JSON.stringify(USERS_BODY), { status: 200 });
      }
      expect(url).toContain(`/users/${ALEX_ID}/metrics?period=7d`);
      return new Response(
        JSON.stringify({
          ...USER_METRICS_BODY,
          userId: ALEX_ID,
          chartData: [
            {
              bucketStart: '2026-12-11T00:00:00+00:00',
              collectiveConsumption: 8,
              memberConsumption: 1.5,
              hasMemberConsumption: true,
            },
          ],
        }),
        { status: 200 },
      );
    });

    const telemetry = await fetchHyphaEnergyMetricsTelemetry({
      communityId: 2,
      period: '7d',
      member: '0x1111111111111111111111111111111111111111',
      deviceIds: [11],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(telemetry.memberConsumptionKwh).toEqual([1.5]);
    expect(telemetry.memberScope).toBe(
      '0x1111111111111111111111111111111111111111',
    );
  });

  it('scopes a meter match to the wallet Hypha.API has on file', async () => {
    const fetchImpl = catalogThen(async (url) =>
      url.endsWith('/users')
        ? new Response(JSON.stringify(USERS_BODY), { status: 200 })
        : new Response(JSON.stringify(USER_METRICS_BODY), { status: 200 }),
    );

    const telemetry = await fetchHyphaEnergyMetricsTelemetry({
      communityId: 2,
      period: '7d',
      member: '0x1111111111111111111111111111111111111111',
      deviceIds: [1],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(telemetry.memberScope).toBe(SOFIA_WALLET.toLowerCase());
  });

  it('does not send community metrics ?member= when the user is unresolved', async () => {
    const fetchImpl = catalogThen(async (url) => {
      if (url.endsWith('/users')) {
        return new Response(JSON.stringify(USERS_BODY), { status: 200 });
      }
      expect(url).toBe(
        'https://api.hypha.energy/v1/communities/2/metrics?period=7d',
      );
      expect(url).not.toContain('member=');
      return new Response(JSON.stringify(WEEK_BODY), { status: 200 });
    });

    const telemetry = await fetchHyphaEnergyMetricsTelemetry({
      communityId: 2,
      period: '7d',
      member: '0x1111111111111111111111111111111111111111',
      deviceIds: [987_654_321],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(telemetry.memberConsumptionKwh).toBeUndefined();
    expect(telemetry.memberScope).toBeUndefined();
    expect(telemetry.totals.producedKwh).toBe(10);
  });

  it('requests Hypha.API community 6 users and metrics for Netherlands-001 factory 9', async () => {
    const fetchImpl = catalogThen(async (url) => {
      if (url.endsWith('/v1/communities/6/users')) {
        return new Response(
          JSON.stringify([
            {
              id: SOFIA_ID,
              fullName: 'Marieke Post',
              meterId: 1,
              walletAddress: null,
            },
          ]),
          { status: 200 },
        );
      }
      expect(url).toBe(
        `https://api.hypha.energy/v1/communities/6/users/${SOFIA_ID}/metrics?period=7d`,
      );
      expect(url).not.toContain('/v1/communities/9/');
      return new Response(JSON.stringify(USER_METRICS_BODY), { status: 200 });
    });

    const telemetry = await fetchHyphaEnergyMetricsTelemetry({
      communityId: 9,
      period: '7d',
      deviceIds: [1],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(telemetry.communityId).toBe(9);
    expect(telemetry.memberConsumptionKwh).toEqual([3.25]);
    expect(metricsUrls(fetchImpl)).toEqual([
      `https://api.hypha.energy/v1/communities/6/users/${SOFIA_ID}/metrics?period=7d`,
    ]);
  });

  it('requests Hypha.API community 6 for Netherlands-001 factory 9', async () => {
    const fetchImpl = catalogThen(async (url) => {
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
    expect(metricsUrls(fetchImpl)).toEqual([
      'https://api.hypha.energy/v1/communities/6/metrics?period=7d',
    ]);
  });

  it('throws on a non-2xx metrics response', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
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

describe('Hypha.API community auto-discovery', () => {
  const previousKey = process.env.ENERGY_API_KEY;
  const previousBase = process.env.ENERGY_API_BASE_URL;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    process.env.ENERGY_API_KEY = 'secret-sentinel';
    process.env.ENERGY_API_BASE_URL = 'https://api.hypha.energy';
    clearHyphaEnergyApiCache();
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-28T12:00:00.000Z'));
  });

  afterEach(() => {
    warn.mockRestore();
    clearHyphaEnergyApiCache();
    if (previousKey === undefined) delete process.env.ENERGY_API_KEY;
    else process.env.ENERGY_API_KEY = previousKey;
    if (previousBase === undefined) delete process.env.ENERGY_API_BASE_URL;
    else process.env.ENERGY_API_BASE_URL = previousBase;
    vi.useRealTimers();
  });

  it('resolves newly linked factory ids from GET /v1/communities', async () => {
    const fetchImpl = catalogThen(async () => {
      throw new Error('metrics should not run during id lookup');
    });

    expect(
      await resolveHyphaApiCommunityId(7, fetchImpl as unknown as typeof fetch),
    ).toBe(8);
    expect(
      await resolveHyphaApiCommunityId(8, fetchImpl as unknown as typeof fetch),
    ).toBe(7);
    expect(
      await resolveHyphaApiCommunityId(9, fetchImpl as unknown as typeof fetch),
    ).toBe(6);
    expect(
      await resolveHyphaApiCommunityId(2, fetchImpl as unknown as typeof fetch),
    ).toBe(2);
    expect(
      await resolveHyphaApiCommunityId(6, fetchImpl as unknown as typeof fetch),
    ).toBeUndefined();
    expect(
      await resolveHyphaApiCommunityId(0, fetchImpl as unknown as typeof fetch),
    ).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(
      'https://api.hypha.energy/v1/communities',
    );
  });

  it('coalesces in-flight catalog fetches and caches the map for the TTL', async () => {
    let catalogLoads = 0;
    const fetchImpl = catalogThen(async () => {
      throw new Error('metrics should not run during id lookup');
    });
    fetchImpl.mockImplementation(async (url: string) => {
      if (isCommunitiesCatalogUrl(url)) {
        catalogLoads += 1;
        return new Response(JSON.stringify(LIVE_HYPHA_API_COMMUNITIES), {
          status: 200,
        });
      }
      throw new Error(`unexpected ${url}`);
    });

    const [wateringse, viseu] = await Promise.all([
      resolveHyphaApiCommunityId(7, fetchImpl as unknown as typeof fetch),
      resolveHyphaApiCommunityId(8, fetchImpl as unknown as typeof fetch),
    ]);
    expect(wateringse).toBe(8);
    expect(viseu).toBe(7);
    expect(catalogLoads).toBe(1);

    expect(
      await resolveHyphaApiCommunityId(9, fetchImpl as unknown as typeof fetch),
    ).toBe(6);
    expect(catalogLoads).toBe(1);

    vi.advanceTimersByTime(HYPHA_API_COMMUNITIES_CACHE_TTL_MS + 1);
    expect(
      await resolveHyphaApiCommunityId(7, fetchImpl as unknown as typeof fetch),
    ).toBe(8);
    expect(catalogLoads).toBe(2);
  });

  it('keeps the last catalog after a transient GET /v1/communities failure', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (isCommunitiesCatalogUrl(url)) {
        return new Response(JSON.stringify(LIVE_HYPHA_API_COMMUNITIES), {
          status: 200,
        });
      }
      throw new Error(`unexpected ${url}`);
    });

    expect(
      await resolveHyphaApiCommunityId(7, fetchImpl as unknown as typeof fetch),
    ).toBe(8);

    vi.advanceTimersByTime(HYPHA_API_COMMUNITIES_CACHE_TTL_MS + 1);
    fetchImpl.mockImplementation(async () => new Response('', { status: 502 }));

    expect(
      await resolveHyphaApiCommunityId(7, fetchImpl as unknown as typeof fetch),
    ).toBe(8);
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalled();
    });
    expect(
      await resolveHyphaApiCommunityId(6, fetchImpl as unknown as typeof fetch),
    ).toBeUndefined();
  });

  it('falls back to the Ponta / Netherlands-001 baseline when the catalog has never loaded', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 502 }));

    expect(
      await resolveHyphaApiCommunityId(2, fetchImpl as unknown as typeof fetch),
    ).toBe(2);
    expect(
      await resolveHyphaApiCommunityId(9, fetchImpl as unknown as typeof fetch),
    ).toBe(6);
    expect(
      await resolveHyphaApiCommunityId(7, fetchImpl as unknown as typeof fetch),
    ).toBeUndefined();
    expect(
      await resolveHyphaApiCommunityId(6, fetchImpl as unknown as typeof fetch),
    ).toBeUndefined();
  });

  it('treats factoryCommunityId 0 as linked when the catalog includes it', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (isCommunitiesCatalogUrl(url)) {
        return new Response(
          JSON.stringify([{ id: 10, factoryCommunityId: 0 }]),
          { status: 200 },
        );
      }
      throw new Error(`unexpected ${url}`);
    });

    expect(
      await resolveHyphaApiCommunityId(0, fetchImpl as unknown as typeof fetch),
    ).toBe(10);
  });

  it('uses the resolved Hypha.API id for Wateringse Veld collective and member metrics', async () => {
    const fetchImpl = catalogThen(async (url) => {
      if (url.endsWith('/v1/communities/8/users')) {
        return new Response(JSON.stringify(USERS_BODY), { status: 200 });
      }
      if (url.includes(`/v1/communities/8/users/${SOFIA_ID}/metrics`)) {
        return new Response(JSON.stringify(USER_METRICS_BODY), { status: 200 });
      }
      if (url.endsWith('/v1/communities/8/metrics?period=7d')) {
        return new Response(JSON.stringify(WEEK_BODY), { status: 200 });
      }
      throw new Error(`unexpected ${url}`);
    });

    const collective = await fetchHyphaEnergyMetricsTelemetry({
      communityId: 7,
      period: '7d',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(collective.communityId).toBe(7);
    expect(collective.totals.producedKwh).toBe(10);

    const member = await fetchHyphaEnergyMetricsTelemetry({
      communityId: 7,
      period: '7d',
      member: SOFIA_WALLET,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(member.memberConsumptionKwh).toEqual([3.25]);
    expect(fetchImpl.mock.calls.map((call) => String(call[0]))).not.toEqual(
      expect.arrayContaining([expect.stringContaining('/v1/communities/7/')]),
    );
    expect(metricsUrls(fetchImpl)).toEqual([
      'https://api.hypha.energy/v1/communities/8/metrics?period=7d',
      `https://api.hypha.energy/v1/communities/8/users/${SOFIA_ID}/metrics?period=7d`,
    ]);
  });

  it('returns an expired catalog immediately while a refresh is still pending', async () => {
    const live = vi.fn(async (url: string) => {
      if (isCommunitiesCatalogUrl(url)) {
        return new Response(JSON.stringify(LIVE_HYPHA_API_COMMUNITIES), {
          status: 200,
        });
      }
      throw new Error(`unexpected ${url}`);
    });
    expect(
      await resolveHyphaApiCommunityId(7, live as unknown as typeof fetch),
    ).toBe(8);

    vi.advanceTimersByTime(HYPHA_API_COMMUNITIES_CACHE_TTL_MS + 1);
    const hung = vi.fn(() => new Promise<Response>(() => {}));
    const resolved = await resolveHyphaApiCommunityId(
      7,
      hung as unknown as typeof fetch,
    );

    expect(resolved).toBe(8);
    expect(hung).toHaveBeenCalled();
    expect(
      await resolveHyphaApiCommunityId(6, hung as unknown as typeof fetch),
    ).toBeUndefined();
  });

  it('bounds a cold catalog wait instead of blocking for the 15s abort', async () => {
    vi.useRealTimers();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-28T12:00:00.000Z'));
    const hung = vi.fn(() => new Promise<Response>(() => {}));
    const pending = resolveHyphaApiCommunityId(
      2,
      hung as unknown as typeof fetch,
    );

    await vi.advanceTimersByTimeAsync(HYPHA_API_COMMUNITIES_FOREGROUND_WAIT_MS);
    expect(await pending).toBe(2);
    expect(
      await resolveHyphaApiCommunityId(7, hung as unknown as typeof fetch),
    ).toBeUndefined();
    expect(hung).toHaveBeenCalled();
  });

  it('caches a valid empty catalog and unmaps previously linked factories', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (isCommunitiesCatalogUrl(url)) {
        return new Response(JSON.stringify(LIVE_HYPHA_API_COMMUNITIES), {
          status: 200,
        });
      }
      throw new Error(`unexpected ${url}`);
    });
    expect(
      await resolveHyphaApiCommunityId(7, fetchImpl as unknown as typeof fetch),
    ).toBe(8);

    vi.advanceTimersByTime(HYPHA_API_COMMUNITIES_CACHE_TTL_MS + 1);
    fetchImpl.mockImplementation(async (url: string) => {
      if (isCommunitiesCatalogUrl(url)) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      throw new Error(`unexpected ${url}`);
    });

    expect(
      await resolveHyphaApiCommunityId(7, fetchImpl as unknown as typeof fetch),
    ).toBe(8);
    await vi.waitFor(async () => {
      expect(
        await resolveHyphaApiCommunityId(
          7,
          fetchImpl as unknown as typeof fetch,
        ),
      ).toBeUndefined();
    });
    expect(
      await resolveHyphaApiCommunityId(2, fetchImpl as unknown as typeof fetch),
    ).toBeUndefined();
    expect(
      await resolveHyphaApiCommunityId(9, fetchImpl as unknown as typeof fetch),
    ).toBeUndefined();
  });

  it('keeps the last catalog when GET /v1/communities returns a malformed body', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (isCommunitiesCatalogUrl(url)) {
        return new Response(JSON.stringify(LIVE_HYPHA_API_COMMUNITIES), {
          status: 200,
        });
      }
      throw new Error(`unexpected ${url}`);
    });
    expect(
      await resolveHyphaApiCommunityId(7, fetchImpl as unknown as typeof fetch),
    ).toBe(8);

    vi.advanceTimersByTime(HYPHA_API_COMMUNITIES_CACHE_TTL_MS + 1);
    fetchImpl.mockImplementation(async () => {
      return new Response(JSON.stringify({ error: 'nope' }), { status: 200 });
    });

    expect(
      await resolveHyphaApiCommunityId(7, fetchImpl as unknown as typeof fetch),
    ).toBe(8);
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalled();
    });
    expect(
      await resolveHyphaApiCommunityId(2, fetchImpl as unknown as typeof fetch),
    ).toBe(2);
  });

  it('does not pass unmapped factory id 6 to Hypha.API metrics', async () => {
    const fetchImpl = catalogThen(async (url) => {
      throw new Error(`metrics must not run for unmapped factory 6: ${url}`);
    });

    const telemetry = await fetchHyphaEnergyMetricsTelemetry({
      communityId: 6,
      period: '7d',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(telemetry.provider).toBe('hypha-api');
    expect(telemetry.dataFrom).toBeNull();
    expect(metricsUrls(fetchImpl)).toEqual([]);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(
      'https://api.hypha.energy/v1/communities',
    );
  });
});
