import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  resolveMemberCaller: vi.fn(),
  loadChainMemberSpaces: vi.fn(),
  getMemberHomeRecommendations: vi.fn(),
}));

// The route's three server calls, without the whole server barrel.
vi.mock('@hypha-platform/core/server', () => mocks);

import { GET } from '../route';

/** Stands for the caller's own database handle; nothing else can equal it. */
const DB = { sentinel: 'caller-db' };
const ADDRESS = '0x1111111111111111111111111111111111111111';
const SUGGESTED = {
  spaces: [{ id: 987_654_322, slug: 'hypha-energy', title: 'Hypha Energy' }],
};

const get = (token: string | null = 'token-a', query = '') =>
  GET(
    new NextRequest(
      `http://localhost/api/v1/people/me/home/recommendations${query}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    ),
  );

beforeEach(() => {
  vi.resetAllMocks();
  mocks.resolveMemberCaller.mockResolvedValue({
    person: { id: 7, slug: 'ada', address: ADDRESS },
    db: DB,
  });
  mocks.loadChainMemberSpaces.mockResolvedValue([
    { id: 987_654_321, slug: 'hypha-platform' },
    { id: 987_654_399, slug: 'space-q' },
  ]);
  mocks.getMemberHomeRecommendations.mockResolvedValue(SUGGESTED);
});

describe('GET /api/v1/people/me/home/recommendations', () => {
  it('answers with the suggested spaces, without the ones the caller is a member of', async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(SUGGESTED);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    // The caller's own spaces, read for the caller's own address.
    expect(mocks.loadChainMemberSpaces).toHaveBeenCalledWith(ADDRESS, {
      db: DB,
    });
    expect(mocks.getMemberHomeRecommendations).toHaveBeenCalledWith(
      { excludeSpaceIds: [987_654_321, 987_654_399] },
      { db: DB },
    );
  });

  it('lets no query change which spaces, or how many, are suggested', async () => {
    await get('token-a', '?spaces=24&slugs=vault-test&exclude=');
    expect(mocks.getMemberHomeRecommendations).toHaveBeenCalledTimes(1);
    expect(mocks.getMemberHomeRecommendations).toHaveBeenCalledWith(
      { excludeSpaceIds: [987_654_321, 987_654_399] },
      { db: DB },
    );
  });

  it('refuses a request with no token, and reads nothing', async () => {
    const response = await get(null);
    expect(response.status).toBe(401);
    expect(mocks.resolveMemberCaller).not.toHaveBeenCalled();
    expect(mocks.getMemberHomeRecommendations).not.toHaveBeenCalled();
  });

  it('answers 404 for a token with no person behind it', async () => {
    mocks.resolveMemberCaller.mockResolvedValue(null);
    const response = await get();
    expect(response.status).toBe(404);
    expect(mocks.getMemberHomeRecommendations).not.toHaveBeenCalled();
  });

  it('answers 500, and suggests nothing, when the caller’s spaces cannot be read', async () => {
    const quiet = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    mocks.loadChainMemberSpaces.mockRejectedValue(new Error('chain down'));
    const response = await get();
    expect(response.status).toBe(500);
    expect(mocks.getMemberHomeRecommendations).not.toHaveBeenCalled();
    quiet.mockRestore();
  });
});
