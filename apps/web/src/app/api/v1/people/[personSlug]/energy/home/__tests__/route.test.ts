import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const {
  findPersonBySlug,
  getDb,
  findSpaces,
  findCommunity,
  readContract,
  fetchEnergyTelemetry,
  readStaleWhileRevalidate,
  checkSpaceAccess,
  state,
} = vi.hoisted(() => ({
  state: { headers: new Headers() },
  findPersonBySlug: vi.fn(),
  getDb: vi.fn(() => ({})),
  findSpaces: vi.fn(),
  findCommunity: vi.fn(),
  readContract: vi.fn(),
  fetchEnergyTelemetry: vi.fn(),
  readStaleWhileRevalidate: vi.fn(
    async ({ load }: { key?: string; load: () => Promise<unknown> }) => load(),
  ),
  checkSpaceAccess: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => state.headers }));
vi.mock('@web/utils/check-space-access', () => ({ checkSpaceAccess }));
vi.mock('@web/utils/stale-while-revalidate', () => ({
  readStaleWhileRevalidate,
  StaleWhileRevalidateBusyError: class StaleWhileRevalidateBusyError extends Error {
    constructor(key: string) {
      super(key);
      this.name = 'StaleWhileRevalidateBusyError';
    }
  },
}));
vi.mock('@hypha-platform/core/server', () => ({
  ENERGY_TELEMETRY_SWR_FRESH_MS: 5 * 60_000,
  ENERGY_TELEMETRY_SWR_MAX_STALE_MS: 24 * 60 * 60_000,
  ENERGY_TELEMETRY_SWR_TTL_SECONDS: 7 * 24 * 60 * 60,
  MEMBER_ENERGY_HOME_TELEMETRY_PERIOD: '2m',
  energyTelemetrySwrCacheKey: (
    communityId: number,
    period: string,
    member?: string | null,
    deviceIds?: number[] | null,
    hyphaApiCommunityId?: number | null,
  ) => {
    const provider =
      hyphaApiCommunityId == null
        ? 'azure'
        : `hypha-api:${hyphaApiCommunityId}`;
    const base = `energy-telemetry:v10:${communityId}:${period}:${provider}`;
    const devices = deviceIds?.length ? deviceIds.join(',') : '';
    if (!member && !devices) return base;
    return `${base}${member ? `:m:${member.toLowerCase()}` : ''}${
      devices ? `:d:${devices}` : ''
    }`;
  },
  resolveHyphaApiCommunityId: async (factoryCommunityId: number) =>
    factoryCommunityId === 2 ? 2 : undefined,
  findPersonBySlug,
  getDb,
  findAllSpacesByWeb3SpaceIds: findSpaces,
  findEnergyCommunityBySpaceId: findCommunity,
  fetchEnergyTelemetry,
  decodeEnergySourceId: (value: string) => value,
  web3Client: { readContract },
  findBankCustomerBySpaceAndProvider: vi.fn(),
  getSpaceBankVirtualAccounts: vi.fn(),
  resolveSpaceExecutorAddress: vi.fn(async () => null),
  DEFAULT_BANK_PROVIDER: 'bridge',
}));
vi.mock('@hypha-platform/core/client', async () => {
  const energy = await vi.importActual<
    typeof import('@hypha-platform/core/energy-home')
  >('@hypha-platform/core/energy-home');
  return {
    ...energy,
    getMemberSpaces: (args: unknown) => args,
    energyPpaV2Abi: [],
  };
});
vi.mock('@web/lib/white-label/person-self-check', () => ({
  refuseOtherPersonOnMappedHost: async () => null,
}));

import { GET } from '../route';

const PERSON = '0x1111111111111111111111111111111111111111';
const PROXY = '0x2222222222222222222222222222222222222222';

const call = (query = '') => {
  state.headers = new Headers({ Authorization: 'Bearer t0ken' });
  return GET(
    new NextRequest(
      `https://app.example/api/v1/people/alice/energy/home${query}`,
      { headers: { Authorization: 'Bearer t0ken' } },
    ),
    { params: Promise.resolve({ personSlug: 'alice' }) },
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  findPersonBySlug.mockResolvedValue({
    slug: 'alice',
    address: PERSON,
  });
  readContract.mockImplementation(async (args: { functionName?: string }) => {
    if (args?.functionName === 'getMember') {
      return { deviceIds: [1n] };
    }
    if (args?.functionName === 'getSourceIds') return [];
    if (args?.functionName === 'getAllSourceOwnerships') return [[], []];
    if (args?.functionName === 'getDebtInStablecoin') return 0n;
    return [1n];
  });
  findSpaces.mockResolvedValue([
    { id: 10, slug: 'ponta', title: 'Ponta do Sol', web3SpaceId: 1 },
  ]);
  findCommunity.mockResolvedValue({
    factoryCommunityId: 2,
    communityProxyAddress: PROXY,
  });
  checkSpaceAccess.mockResolvedValue({ hasAccess: true });
  fetchEnergyTelemetry.mockResolvedValue({
    enabled: true,
    configured: true,
    period: '2m',
    labels: ['2026-11', '2026-12'],
    consumptionKwh: [10, 4],
    consumptionByMeter: [{ meterId: 1, valuesKwh: [3, 1] }],
    productionBySource: [],
    gridImportKwh: [0, 0],
    gridExportKwh: [0, 0],
    totals: {
      producedKwh: 0,
      consumedKwh: 14,
      netKwh: -14,
      gridImportedKwh: 0,
      gridExportedKwh: 0,
    },
    dataFrom: '2026-11-01T00:00:00.000Z',
    dataTo: '2026-12-11T00:00:00.000Z',
    communityId: 2,
  });
});

describe('GET people/:personSlug/energy/home', () => {
  it('loads two months of telemetry through the shared SWR cache', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.communities[0].spaceSlug).toBe('ponta');
    expect(body.communities[0].youUsedKwh).toBe(1);
    expect(readStaleWhileRevalidate).toHaveBeenCalledTimes(1);
    expect(
      (readStaleWhileRevalidate.mock.calls[0]?.[0] as { key: string }).key,
    ).toBe(`energy-telemetry:v10:2:2m:hypha-api:2:m:${PERSON}:d:1`);
    expect(fetchEnergyTelemetry).toHaveBeenCalledWith({
      communityId: 2,
      period: '2m',
      member: PERSON,
      deviceIds: [1],
      apiCommunityId: 2,
    });
  });

  it('returns cached Home telemetry without waiting on a pending catalog refresh', async () => {
    readStaleWhileRevalidate.mockImplementation(
      async ({ key }: { key?: string; load: () => Promise<unknown> }) => {
        expect(key).toBe(
          `energy-telemetry:v10:2:2m:hypha-api:2:m:${PERSON}:d:1`,
        );
        return {
          enabled: true,
          configured: true,
          period: '2m',
          labels: ['2026-11', '2026-12'],
          consumptionKwh: [10, 4],
          consumptionByMeter: [{ meterId: 1, valuesKwh: [3, 1] }],
          productionBySource: [],
          gridImportKwh: [0, 0],
          gridExportKwh: [0, 0],
          totals: {
            producedKwh: 0,
            consumedKwh: 14,
            netKwh: -14,
            gridImportedKwh: 0,
            gridExportedKwh: 0,
          },
          dataFrom: '2026-11-01T00:00:00.000Z',
          dataTo: '2026-12-11T00:00:00.000Z',
          communityId: 2,
        };
      },
    );
    fetchEnergyTelemetry.mockImplementation(() => new Promise(() => {}));

    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.communities[0].spaceSlug).toBe('ponta');
    expect(body.communities[0].youUsedKwh).toBe(1);
    expect(fetchEnergyTelemetry).not.toHaveBeenCalled();
  });

  it('skips Azure interval_readings when includeTelemetry=false', async () => {
    const res = await call('?includeTelemetry=false');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.communities).toEqual([
      expect.objectContaining({
        spaceSlug: 'ponta',
        spaceTitle: 'Ponta do Sol',
        youUsedKwh: null,
        oweThisMonth: null,
      }),
    ]);
    expect(fetchEnergyTelemetry).not.toHaveBeenCalled();
    expect(readStaleWhileRevalidate).not.toHaveBeenCalled();
  });
});
