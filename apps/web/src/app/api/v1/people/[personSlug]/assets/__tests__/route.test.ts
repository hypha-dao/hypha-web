import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * My wallet on Home asks this route for the signed-in person's balances, by
 * the slug Home read from the service database. A person who signed up on a
 * preview is in that database only: the preview has its own, and the
 * authenticated connection is the database the preview was branched from.
 * The route looked the slug up there and answered 404 "Person not found", so
 * a brand-new account saw "Couldn't load your wallet".
 *
 * The route now reads the person on the app's own connection, which checks
 * no token. So the token is verified first: nothing is looked up, and no
 * wallet is read, for a token that is nobody's.
 */

const ADDRESS = '0x1111111111111111111111111111111111111111';

const { SERVICE_DB, AUTHENTICATED_DB, world } = vi.hoisted(() => ({
  /** The app's own database: where profiles are written. */
  SERVICE_DB: { sentinel: 'service-db' },
  /** The authenticated connection: another database on a preview. */
  AUTHENTICATED_DB: { sentinel: 'authenticated-db' },
  world: {
    token: 'token-of-the-new-person' as string | null,
    /** Tokens Privy verifies. */
    privyAccepts: new Set<string>(),
    /** Tokens the authenticated database connection accepts. */
    databaseAccepts: new Set<string>(),
    /** slug → the databases that person's row is in. */
    people: new Map<string, unknown[]>(),
  },
}));

const server = vi.hoisted(() => ({
  findPersonBySlug: vi.fn(),
  connectionFor: vi.fn(),
  getDb: vi.fn(),
  verifyPrivyAuthToken: vi.fn(),
  verifyAuth: vi.fn(),
  getTokenBalancesByAddress: vi.fn(),
  findAllTokens: vi.fn(),
  findAllSpacesByWeb3SpaceIds: vi.fn(),
  getTokenPrice: vi.fn(),
  getTokenMeta: vi.fn(),
  getMutualCreditInfo: vi.fn(),
  getUsdRates: vi.fn(),
  convertToUsd: vi.fn(),
  web3Client: { readContract: vi.fn(), multicall: vi.fn() },
}));

vi.mock('@hypha-platform/core/server', () => server);
// The token catalogue, cut down to two tokens every wallet lists. What the
// route does with balances is not what is tested here.
vi.mock('@hypha-platform/core/client', () => {
  const USDC = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const HYPHA = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const TOKENS = [
    {
      symbol: 'USDC',
      name: 'USD Coin',
      address: USDC,
      icon: '',
      type: 'liquid',
    },
    {
      symbol: 'HYPHA',
      name: 'Hypha',
      address: HYPHA,
      icon: '',
      type: 'utility',
    },
  ];
  const catalogue = TOKENS.map((token) => token.address);
  return {
    TOKENS,
    validTokenTypes: ['utility', 'liquid'],
    HYPHA_PRICE_USD: 0.25,
    isHyphaToken: (address: string) => address === HYPHA,
    getEnergyBalances: (args: unknown) => args,
    getMemberSpaces: (args: unknown) => args,
    getEnergyCommunityTokenAddresses: () => [],
    getEnergyCommunityToken: () => undefined,
    getEnergyCommunityTokensForSpace: () => [],
    getEnergyCommunityDisplayDecimals: (_address: string, decimals: number) =>
      decimals,
    buildKnownTreasuryAddressSet: (
      _tokens: unknown,
      extra: (string | undefined)[],
    ) =>
      new Set(
        [...catalogue, ...extra]
          .filter((address): address is string => Boolean(address))
          .map((address) => address.toLowerCase()),
      ),
    isVisibleWalletToken: (address: string | undefined, known: Set<string>) =>
      Boolean(address && known.has(address.toLowerCase())),
  };
});
vi.mock('next/headers', () => ({
  headers: async () =>
    new Headers(world.token ? { Authorization: `Bearer ${world.token}` } : {}),
}));
// The main app: no mapped host, so nothing is refused.
vi.mock('@web/lib/white-label/person-self-check', () => ({
  refuseOtherPersonOnMappedHost: async () => null,
}));
// Only the route-params type is read from this package.
vi.mock('@hypha-platform/epics', () => ({}));

import { GET } from '../route';

const sentinelOf = (database: unknown) =>
  (database as { sentinel?: string } | null)?.sentinel;

/** Nothing about a person or a wallet was read. */
function expectNothingRead() {
  expect(server.connectionFor).not.toHaveBeenCalled();
  expect(server.findPersonBySlug).not.toHaveBeenCalled();
  expect(server.getTokenBalancesByAddress).not.toHaveBeenCalled();
  expect(server.findAllTokens).not.toHaveBeenCalled();
  expect(server.web3Client.readContract).not.toHaveBeenCalled();
  expect(server.web3Client.multicall).not.toHaveBeenCalled();
}

const get = (slug: string) =>
  GET(new NextRequest(`http://localhost/api/v1/people/${slug}/assets`), {
    params: Promise.resolve({ personSlug: slug }),
  });

beforeEach(() => {
  vi.resetAllMocks();
  world.token = 'token-of-the-new-person';
  world.privyAccepts = new Set(['token-of-the-new-person']);
  world.databaseAccepts = new Set();
  server.verifyPrivyAuthToken.mockImplementation(async (token: string) =>
    world.privyAccepts.has(token)
      ? { ok: true, userId: 'did:privy:new-person' }
      : { ok: false, reason: 'invalid token' },
  );
  // The authenticated connection carries the token it was opened with.
  server.getDb.mockImplementation(({ authToken }: { authToken: string }) => ({
    ...AUTHENTICATED_DB,
    authToken,
  }));
  server.verifyAuth.mockImplementation(
    async ({ db }: { db: { authToken: string } }) =>
      world.databaseAccepts.has(db.authToken),
  );
  world.people = new Map<string, unknown[]>([
    // Signed up on this preview: in the preview's own database only.
    ['qafresh', [SERVICE_DB]],
    // An older account: in both.
    ['groktest', [SERVICE_DB, AUTHENTICATED_DB]],
  ]);
  server.connectionFor.mockReturnValue(SERVICE_DB);
  server.findPersonBySlug.mockImplementation(
    async ({ slug }: { slug: string }, { db }: { db: unknown }) =>
      world.people
        .get(slug)
        ?.some((home) => sentinelOf(home) === sentinelOf(db))
        ? { id: 987_654_321, slug, address: ADDRESS }
        : null,
  );
  // A wallet that holds nothing, with every source answering.
  server.web3Client.readContract.mockResolvedValue(null);
  server.web3Client.multicall.mockImplementation(
    async ({ contracts }: { contracts: { functionName: string }[] }) =>
      contracts.map(({ functionName }) =>
        functionName === 'decimals'
          ? { status: 'success', result: 18 }
          : { status: 'success', result: 0n },
      ),
  );
  server.getTokenBalancesByAddress.mockResolvedValue([]);
  server.findAllTokens.mockResolvedValue([]);
  server.getTokenPrice.mockResolvedValue({});
  server.getUsdRates.mockResolvedValue({});
  server.convertToUsd.mockImplementation((amount: number) => amount);
  server.getTokenMeta.mockImplementation(async (address: string) => ({
    symbol: address,
    name: address,
  }));
});

describe('GET /api/v1/people/{slug}/assets', () => {
  it('finds a person who is in the service database only, and answers their empty wallet', async () => {
    const response = await get('qafresh');
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      assets: { value: number; usdEqual: number }[];
      balance: number;
      incompleteSources: string[];
    };
    // The tokens every wallet lists, each at zero: Home's empty state.
    expect(body.assets).toHaveLength(2);
    expect(body.assets.every((asset) => asset.value === 0)).toBe(true);
    expect(body.balance).toBe(0);
    expect(body.incompleteSources).toEqual([]);
    // Looked up where profiles are written, and read for their own address.
    expect(server.connectionFor).toHaveBeenCalledWith({
      actor: { kind: 'service', name: 'person-wallet' },
    });
    expect(server.findPersonBySlug).toHaveBeenCalledTimes(1);
    expect(server.findPersonBySlug).toHaveBeenCalledWith(
      { slug: 'qafresh' },
      { db: SERVICE_DB },
    );
    expect(server.getTokenBalancesByAddress).toHaveBeenCalledWith(ADDRESS);
  });

  it('verifies the token of the new person before it looks anyone up', async () => {
    const response = await get('qafresh');
    expect(response.status).toBe(200);
    expect(server.verifyPrivyAuthToken).toHaveBeenCalledWith(
      'token-of-the-new-person',
    );
    expect(
      server.verifyPrivyAuthToken.mock.invocationCallOrder[0]!,
    ).toBeLessThan(server.connectionFor.mock.invocationCallOrder[0]!);
    expect(
      server.verifyPrivyAuthToken.mock.invocationCallOrder[0]!,
    ).toBeLessThan(server.findPersonBySlug.mock.invocationCallOrder[0]!);
    // Privy confirmed it: the database is not asked as well.
    expect(server.verifyAuth).not.toHaveBeenCalled();
  });

  it("refuses a token that is nobody's, and reads no person and no wallet", async () => {
    world.token = 'made-up-token';
    const response = await get('qafresh');
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
    // Both checks were asked, and both said no.
    expect(server.verifyPrivyAuthToken).toHaveBeenCalledWith('made-up-token');
    expect(server.verifyAuth).toHaveBeenCalledTimes(1);
    expectNothingRead();
  });

  it('gives a made-up token the same answer for a slug nobody has', async () => {
    world.token = 'made-up-token';
    const known = await get('groktest');
    const unknown = await get('nobody-has-this-slug');
    expect(known.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await unknown.json()).toEqual(await known.json());
    expectNothingRead();
  });

  it('refuses when the verification itself fails', async () => {
    server.verifyPrivyAuthToken.mockRejectedValue(new Error('privy down'));
    const response = await get('qafresh');
    expect(response.status).toBe(401);
    expectNothingRead();

    // Privy cannot confirm, and the database connection cannot be opened.
    server.verifyPrivyAuthToken.mockResolvedValue({
      ok: false,
      reason: 'Missing required environment variables',
    });
    server.getDb.mockImplementation(() => {
      throw new Error('connection string is missing');
    });
    const second = await get('qafresh');
    expect(second.status).toBe(401);
    expectNothingRead();
  });

  it('accepts a token the authenticated connection accepts where Privy cannot confirm it, as before', async () => {
    world.token = 'token-only-the-database-knows';
    world.databaseAccepts = new Set(['token-only-the-database-knows']);
    const response = await get('qafresh');
    expect(response.status).toBe(200);
    expect(server.verifyAuth).toHaveBeenCalledTimes(1);
    expect(server.verifyAuth.mock.invocationCallOrder[0]!).toBeLessThan(
      server.findPersonBySlug.mock.invocationCallOrder[0]!,
    );
  });

  it('lets a signed-in person see the wallet of another person, as before', async () => {
    // The token is the new person's, the wallet is Grok Test's.
    const response = await get('groktest');
    expect(response.status).toBe(200);
    expect(server.findPersonBySlug).toHaveBeenCalledWith(
      { slug: 'groktest' },
      expect.objectContaining({ db: SERVICE_DB }),
    );
  });

  it('still answers for a person who is in both databases', async () => {
    const response = await get('groktest');
    expect(response.status).toBe(200);
    expect(server.findPersonBySlug).toHaveBeenCalledWith(
      { slug: 'groktest' },
      { db: SERVICE_DB },
    );
  });

  it('answers 404 for a slug nobody has, and reads no wallet', async () => {
    const response = await get('nobody-has-this-slug');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Person not found' });
    expect(server.getTokenBalancesByAddress).not.toHaveBeenCalled();
    expect(server.web3Client.readContract).not.toHaveBeenCalled();
  });

  it('answers 400 for a person without a wallet address', async () => {
    server.findPersonBySlug.mockResolvedValue({
      id: 987_654_322,
      slug: 'qafresh',
      address: null,
    });
    const response = await get('qafresh');
    expect(response.status).toBe(400);
    expect(server.getTokenBalancesByAddress).not.toHaveBeenCalled();
  });

  it('answers 401 without a token, before any check or lookup', async () => {
    world.token = null;
    const response = await get('qafresh');
    expect(response.status).toBe(401);
    expect(server.verifyPrivyAuthToken).not.toHaveBeenCalled();
    expect(server.verifyAuth).not.toHaveBeenCalled();
    expectNothingRead();
  });
});
