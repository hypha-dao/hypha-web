import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  resolveMemberCaller: vi.fn(),
  getMemberHomeSignalsPage: vi.fn(),
  decodeMemberHomeSignalCursor: vi.fn(),
}));

// The route's server calls, without the whole server barrel. The sorts, the
// time filters and the page sizes (`@hypha-platform/core/member-home-feed`)
// are the real ones.
vi.mock('@hypha-platform/core/server', () => mocks);

import { GET } from '../route';

/** Stands for the caller's own database handle; nothing else can equal it. */
const DB = { sentinel: 'caller-db' };
const CALLER_ID = 7;
const CURSOR = {
  sort: 'activity',
  activity: '2026-11-01 09:30:00.123456',
  created: '2026-10-20 08:00:00.654321',
  id: 77,
};
const PAGE = {
  items: [{ id: 301, title: 'Open office hours' }],
  total: 258,
  nextCursor: 'next-page',
  facets: {
    spaces: [{ slug: 'hypha', count: 258 }],
    time: { all: 258, week: 15, month: 100 },
    types: [{ type: 'opportunity', count: 258 }],
  },
};

const get = (search = '', token: string | null = 'token-a') =>
  GET(
    new NextRequest(`http://localhost/api/v1/people/me/home/signals${search}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }),
  );

/** What the route asked the page read for. */
const asked = () => mocks.getMemberHomeSignalsPage.mock.calls.at(-1)?.[0];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.resolveMemberCaller.mockResolvedValue({
    person: { id: CALLER_ID, slug: 'ada' },
    db: DB,
  });
  mocks.getMemberHomeSignalsPage.mockResolvedValue(PAGE);
  mocks.decodeMemberHomeSignalCursor.mockImplementation(
    (raw: string, sort: string) =>
      raw === 'good' ? { ...CURSOR, sort } : null,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GET /api/v1/people/me/home/signals', () => {
  it('answers 401 without a Bearer token and looks nobody up', async () => {
    const res = await get('', null);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(mocks.resolveMemberCaller).not.toHaveBeenCalled();
    expect(mocks.getMemberHomeSignalsPage).not.toHaveBeenCalled();
  });

  it("answers the first page of the caller's own signals, never cached", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(PAGE);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(mocks.resolveMemberCaller).toHaveBeenCalledWith('token-a');
    // Latest activity, the standard page, no cursor and no filter.
    expect(asked()).toEqual({
      personId: CALLER_ID,
      sort: 'activity',
      cursor: null,
      limit: 20,
      spaces: [],
      time: 'all',
      type: '',
      query: '',
    });
    // Read with the caller's own database handle.
    expect(mocks.getMemberHomeSignalsPage.mock.calls[0]?.[1]).toEqual({
      db: DB,
    });
  });

  it('passes the order, the cursor and every filter on', async () => {
    const res = await get(
      '?sort=newest&cursor=good&limit=10&space=hypha&space=%20energy%20&space=&time=week&type=%20tension%20&q=office%20hours',
    );
    expect(res.status).toBe(200);
    expect(mocks.decodeMemberHomeSignalCursor).toHaveBeenCalledWith(
      'good',
      'newest',
    );
    expect(asked()).toEqual({
      personId: CALLER_ID,
      sort: 'newest',
      cursor: { ...CURSOR, sort: 'newest' },
      limit: 10,
      spaces: ['hypha', 'energy'],
      time: 'week',
      type: 'tension',
      query: 'office hours',
    });
  });

  it('reads whose signals from the token alone, whatever the address says', async () => {
    await get('?personId=4242&person=4242&id=4242');
    expect(asked().personId).toBe(CALLER_ID);
  });

  it('falls back to latest activity and every time for values it does not know', async () => {
    await get('?sort=oldest&time=decade');
    expect(asked()).toMatchObject({ sort: 'activity', time: 'all' });
  });

  it('refuses a cursor it cannot read, and reads nothing', async () => {
    const res = await get('?cursor=garbage');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid cursor' });
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(mocks.getMemberHomeSignalsPage).not.toHaveBeenCalled();
  });

  it.each(['0', '-1', '51', '2.5', 'many', ''])(
    'refuses the page size "%s"',
    async (limit) => {
      const res = await get(`?limit=${limit}`);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Invalid limit' });
      expect(mocks.getMemberHomeSignalsPage).not.toHaveBeenCalled();
    },
  );

  it('takes the largest page size', async () => {
    const res = await get('?limit=50');
    expect(res.status).toBe(200);
    expect(asked().limit).toBe(50);
  });

  it('refuses more spaces than a member can choose', async () => {
    const many = Array.from({ length: 201 }, (_, index) => `space=s${index}`);
    const res = await get(`?${many.join('&')}`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Too many spaces' });
    expect(mocks.getMemberHomeSignalsPage).not.toHaveBeenCalled();
  });

  it('refuses a type longer than a type is', async () => {
    const res = await get(`?type=${'x'.repeat(81)}`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid type' });
  });

  it('cuts a long search to what the search reads', async () => {
    await get(`?q=${'a'.repeat(500)}`);
    expect(asked().query).toBe('a'.repeat(120));
  });

  it('answers 404 for a token that belongs to no person', async () => {
    mocks.resolveMemberCaller.mockResolvedValue(null);
    const res = await get();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'User not found' });
    expect(mocks.getMemberHomeSignalsPage).not.toHaveBeenCalled();
  });

  it('answers 404 when the person is gone by the time the page is read', async () => {
    mocks.getMemberHomeSignalsPage.mockResolvedValue(null);
    const res = await get();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'User not found' });
  });

  it('answers 500 without the reason when the read fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.getMemberHomeSignalsPage.mockRejectedValue(
      new Error('relation "coherences" does not exist'),
    );
    const res = await get();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Failed to load signals' });
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(logged).toHaveBeenCalled();
  });
});
