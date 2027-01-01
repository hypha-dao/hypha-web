import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  findPersonBySlug,
  resolvePerson,
  getDb,
  state,
  readContract,
  findSpaces,
  findCommunity,
} = vi.hoisted(() => ({
  state: { headers: new Headers() },
  findPersonBySlug: vi.fn(),
  resolvePerson: vi.fn(),
  getDb: vi.fn(() => ({})),
  readContract: vi.fn(),
  findSpaces: vi.fn(),
  findCommunity: vi.fn(),
}));

vi.mock('@hypha-platform/core/server', () => ({
  findPersonBySlug,
  getDb,
  // The wallet route verifies the token, then looks the person up in the
  // app's own database.
  connectionFor: () => ({}),
  verifyPrivyAuthToken: async () => ({ ok: true, userId: 'did:privy:alice' }),
  verifyAuth: async () => false,
  resolvePersonFromAuthToken: resolvePerson,
  findAllSpacesByWeb3SpaceIds: findSpaces,
  findEnergyCommunityBySpaceId: findCommunity,
  web3Client: { readContract },
}));
vi.mock('next/headers', () => ({ headers: async () => state.headers }));
vi.mock('@hypha-platform/core/client', () => ({
  getMemberSpaces: (args: unknown) => args,
  memberEnergyHomeIncludeTelemetry: () => true,
  membershipOnlyEnergyCommunity: (input: {
    spaceSlug: string;
    spaceTitle: string;
  }) => ({
    ...input,
    youUsedKwh: null,
    youMadeKwh: null,
    communityUsedKwh: null,
    communityMadeKwh: null,
    oweThisMonth: null,
    oweLastMonth: null,
    settleAmount: null,
    treasuryAddress: null,
    bank: null,
  }),
}));
vi.mock('@web/utils/stale-while-revalidate', () => ({
  readStaleWhileRevalidate: ({ load }: { load: () => Promise<unknown> }) =>
    load(),
  StaleWhileRevalidateBusyError: class StaleWhileRevalidateBusyError extends Error {
    constructor(key: string) {
      super(key);
      this.name = 'StaleWhileRevalidateBusyError';
    }
  },
}));
vi.mock('@hypha-platform/epics', () => ({}));
vi.mock('@web/utils/check-space-access', () => ({ checkSpaceAccess: vi.fn() }));

import { NextRequest } from 'next/server';
import { GET as getAssets } from '../../../app/api/v1/people/[personSlug]/assets/route';
import { GET as getEnergyHome } from '../../../app/api/v1/people/[personSlug]/energy/home/route';
import { WL_SPACE_HEADER } from '../constants';

type Handler = typeof getAssets;
const ROUTES: [string, Handler, string][] = [
  ['assets', getAssets, 'assets'],
  ['energy/home', getEnergyHome as unknown as Handler, 'energy/home'],
];

const call = (
  handler: Handler,
  path: string,
  slug: string,
  { host, token }: { host: boolean; token: boolean },
) => {
  const headers = {
    ...(host ? { [WL_SPACE_HEADER]: 'own-space' } : {}),
    ...(token ? { Authorization: 'Bearer t0ken' } : {}),
  };
  state.headers = new Headers(headers);
  return handler(
    new NextRequest(`https://app.example/api/v1/people/${slug}/${path}`, {
      headers,
    }),
    { params: Promise.resolve({ personSlug: slug }) },
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  findPersonBySlug.mockResolvedValue(null);
  resolvePerson.mockResolvedValue({ id: 1, slug: 'alice' });
});

describe.each(ROUTES)('GET people/:personSlug/%s', (_name, handler, path) => {
  it("a host request for the token's own person goes on to the read", async () => {
    await call(handler, path, 'alice', { host: true, token: true });
    expect(resolvePerson).toHaveBeenCalledWith('t0ken');
    expect(findPersonBySlug).toHaveBeenCalledTimes(1);
  });

  it('a host request for another person is a 403 and reads nothing', async () => {
    const res = await call(handler, path, 'bob', { host: true, token: true });
    expect(res.status).toBe(403);
    expect(findPersonBySlug).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it('a host request whose token names no person is a 401', async () => {
    resolvePerson.mockResolvedValue(null);
    const res = await call(handler, path, 'alice', { host: true, token: true });
    expect(res.status).toBe(401);
    expect(findPersonBySlug).not.toHaveBeenCalled();
  });

  it('a host request whose person lookup fails is refused, never let through', async () => {
    resolvePerson.mockRejectedValue(new Error('down'));
    const res = await call(handler, path, 'alice', { host: true, token: true });
    expect(res.status).toBe(500);
    expect(findPersonBySlug).not.toHaveBeenCalled();
  });

  it('no token: a 401, as before, with or without the host header', async () => {
    for (const host of [true, false]) {
      const res = await call(handler, path, 'alice', { host, token: false });
      expect(res.status).toBe(401);
    }
    expect(resolvePerson).not.toHaveBeenCalled();
  });

  it('the main app (no host header) is unchanged: any slug reaches the read, no check', async () => {
    for (const slug of ['alice', 'bob']) {
      await call(handler, path, slug, { host: false, token: true });
    }
    expect(resolvePerson).not.toHaveBeenCalled();
    expect(findPersonBySlug).toHaveBeenCalledTimes(2);
  });
});

describe('GET people/:personSlug/energy/home on a host: the host Space only', () => {
  beforeEach(() => {
    findPersonBySlug.mockResolvedValue({
      slug: 'alice',
      address: '0x1111111111111111111111111111111111111111',
    });
    readContract.mockResolvedValue([1n, 2n]);
    findSpaces.mockResolvedValue([
      { id: 10, slug: 'own-space', web3SpaceId: 1 },
      { id: 20, slug: 'other-space', web3SpaceId: 2 },
    ]);
    // No community row: the route stops before the on-chain figures.
    findCommunity.mockResolvedValue(null);
  });

  it('a host request looks up only the host Space', async () => {
    await call(getEnergyHome as unknown as Handler, 'energy/home', 'alice', {
      host: true,
      token: true,
    });
    expect(findCommunity.mock.calls.map(([id]) => id)).toEqual([10]);
  });

  it('the main app looks up every Space of the person, as before', async () => {
    await call(getEnergyHome as unknown as Handler, 'energy/home', 'alice', {
      host: false,
      token: true,
    });
    expect(findCommunity.mock.calls.map(([id]) => id)).toEqual([10, 20]);
  });
});
