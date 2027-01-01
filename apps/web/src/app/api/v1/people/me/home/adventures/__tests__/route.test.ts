import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  resolveMemberCaller: vi.fn(),
  getMemberHomeAdventureDirectory: vi.fn(),
}));

// The route's two server calls, without the whole server barrel.
vi.mock('@hypha-platform/core/server', () => mocks);

import { GET } from '../route';

/** Stands for the caller's own database handle; nothing else can equal it. */
const DB = { sentinel: 'caller-db' };
const DIRECTORY = {
  quests: [{ id: 401, slug: 'solar-pilot' }],
  milestones: [],
  tasks: [{ id: 601, slug: 'meter-survey' }],
  failed: [],
};

const get = (token: string | null = 'token-a', query = '') =>
  GET(
    new NextRequest(
      `http://localhost/api/v1/people/me/home/adventures${query}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    ),
  );

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.resolveMemberCaller.mockResolvedValue({
    person: { id: 7, slug: 'ada' },
    db: DB,
  });
  mocks.getMemberHomeAdventureDirectory.mockResolvedValue(DIRECTORY);
});

describe('GET /api/v1/people/me/home/adventures', () => {
  it("answers with the caller's own lists, read with the caller's database", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(DIRECTORY);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveMemberCaller).toHaveBeenCalledWith('token-a');
    expect(mocks.getMemberHomeAdventureDirectory).toHaveBeenCalledWith(
      { personId: 7 },
      { db: DB },
    );
  });

  it('lets no query choose whose lists are read', async () => {
    await get('token-a', '?personId=8&person=grace');
    expect(mocks.getMemberHomeAdventureDirectory).toHaveBeenCalledTimes(1);
    expect(mocks.getMemberHomeAdventureDirectory).toHaveBeenCalledWith(
      { personId: 7 },
      { db: DB },
    );
  });

  it('refuses a request with no token, and reads nothing', async () => {
    const response = await get(null);
    expect(response.status).toBe(401);
    expect(mocks.resolveMemberCaller).not.toHaveBeenCalled();
    expect(mocks.getMemberHomeAdventureDirectory).not.toHaveBeenCalled();
  });

  it('answers 404 for a token with no person behind it', async () => {
    mocks.resolveMemberCaller.mockResolvedValue(null);
    const response = await get();
    expect(response.status).toBe(404);
    expect(mocks.getMemberHomeAdventureDirectory).not.toHaveBeenCalled();
  });

  it('answers 404 when the person is gone by the time the lists are read', async () => {
    mocks.getMemberHomeAdventureDirectory.mockResolvedValue(null);
    expect((await get()).status).toBe(404);
  });

  it('answers 500, with no lists, when the read fails', async () => {
    mocks.getMemberHomeAdventureDirectory.mockRejectedValue(
      new Error('connection lost'),
    );
    const response = await get();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: 'Failed to load adventures',
    });
  });
});
