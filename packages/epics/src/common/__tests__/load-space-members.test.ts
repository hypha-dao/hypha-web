import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetSharedGets, sharedGet } from '@hypha-platform/core/shared-get';

import { ROSTER_PAGE_REUSE_MS } from '@hypha-platform/core/swr-keys';

import { loadSpaceMembers } from '../load-space-members';

/**
 * The discussion thread's member list, as it was loaded before the page
 * requests were shared: a plain `fetch` per page. The list must stay the same.
 */
async function loadSpaceMembersBefore(
  spaceSlug: string,
  authToken: string | null,
) {
  const headers: HeadersInit = {};
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const people: unknown[] = [];
  const pageSize = 100;
  for (let page = 1; page <= 20; page += 1) {
    const response = await fetch(
      `/api/v1/spaces/${encodeURIComponent(
        spaceSlug,
      )}/members?page=${page}&pageSize=${pageSize}`,
      { headers },
    );
    if (!response.ok) break;
    const body = (await response.json()) as {
      persons?: { data?: unknown[]; pagination?: { pageCount?: number } };
    };
    const batch = body.persons?.data ?? [];
    people.push(...batch);
    const pageCount = body.persons?.pagination?.pageCount;
    if (batch.length < pageSize) break;
    if (pageCount != null && page >= pageCount) break;
  }
  return people;
}

const MEMBER_TOKEN = 'token-of-member';

type Roster = {
  /** Members of the space, in roster order. */
  total: number;
  /** Sent as `pagination.pageCount`; left out when undefined. */
  pageCount?: number;
  /** The first page that answers with an error status, if any. */
  failFromPage?: number;
  /** Only this token may read the roster; others get 401. */
  membersOnly?: boolean;
};

let roster: Roster;
const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>();

const person = (id: number) => ({ id, name: `Person ${id}` });

function answer(url: string, init?: RequestInit): Response {
  const { searchParams } = new URL(url, 'https://hypha.test');
  const page = Number(searchParams.get('page'));
  const pageSize = Number(searchParams.get('pageSize'));
  const token = (init?.headers as Record<string, string> | undefined)
    ?.Authorization;
  if (roster.membersOnly && token !== `Bearer ${MEMBER_TOKEN}`) {
    return Response.json({ error: 'Authentication required' }, { status: 401 });
  }
  if (roster.failFromPage != null && page >= roster.failFromPage) {
    return Response.json({ error: 'unavailable' }, { status: 503 });
  }
  const first = (page - 1) * pageSize;
  const count = Math.max(0, Math.min(pageSize, roster.total - first));
  return Response.json({
    persons: {
      data: Array.from({ length: count }, (_, index) =>
        person(first + index + 1),
      ),
      pagination:
        roster.pageCount === undefined ? {} : { pageCount: roster.pageCount },
    },
    spaces: { data: [] },
  });
}

const pagesAsked = () =>
  fetchMock.mock.calls.map(([url]) =>
    Number(new URL(url, 'https://hypha.test').searchParams.get('page')),
  );

beforeEach(() => {
  roster = { total: 0 };
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url, init) => answer(url, init));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  forgetSharedGets(() => true);
  vi.unstubAllGlobals();
});

describe('loadSpaceMembers', () => {
  const cases: Array<[string, Roster, number[]]> = [
    ['an empty roster', { total: 0 }, [1]],
    ['one short page', { total: 37 }, [1]],
    ['three pages, the last one short', { total: 250 }, [1, 2, 3]],
    [
      'two full pages, ended by the page count',
      { total: 200, pageCount: 2 },
      [1, 2],
    ],
    [
      'two full pages and no page count: one more page is read',
      { total: 200 },
      [1, 2, 3],
    ],
    [
      'a page that fails: the members read so far',
      { total: 250, failFromPage: 2 },
      [1, 2],
    ],
    ['a roster that fails at once', { total: 250, failFromPage: 1 }, [1]],
  ];

  it.each(cases)(
    'returns the same members as before for %s',
    async (_name, given, pages) => {
      roster = given;
      const before = await loadSpaceMembersBefore('garden', MEMBER_TOKEN);
      const urlsBefore = fetchMock.mock.calls.map(([url]) => url);
      fetchMock.mockClear();

      const now = await loadSpaceMembers('garden', MEMBER_TOKEN);
      expect(now).toEqual(before);
      // The same pages, at the same URLs, in the same order.
      expect(pagesAsked()).toEqual(pages);
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(urlsBefore);
    },
  );

  it('stops after 20 pages, as before', async () => {
    roster = { total: 5_000 };
    const members = await loadSpaceMembers('garden', MEMBER_TOKEN);
    expect(members).toHaveLength(2_000);
    expect(pagesAsked()).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('sends the token when there is one, and no header when there is none', async () => {
    roster = { total: 3 };
    await loadSpaceMembers('garden', MEMBER_TOKEN);
    await loadSpaceMembers('garden', null);
    expect(fetchMock.mock.calls.map(([, init]) => init?.headers)).toEqual([
      { Authorization: `Bearer ${MEMBER_TOKEN}` },
      {},
    ]);
  });

  it('shares page 1 with another reader asking at the same moment, and still reads the other pages', async () => {
    roster = { total: 250 };
    const page1 = '/api/v1/spaces/garden/members?page=1&pageSize=100';
    // The members hook, which sends a Content-Type too.
    const hook = sharedGet(page1, {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${MEMBER_TOKEN}`,
    });
    const thread = loadSpaceMembers('garden', MEMBER_TOKEN);

    const [members, hookPage] = await Promise.all([thread, hook]);
    // Page 1 once for both; pages 2 and 3 for the thread.
    expect(pagesAsked()).toEqual([1, 2, 3]);
    expect(hookPage).toMatchObject({ kind: 'ok', joined: false });
    expect(members).toEqual(
      Array.from({ length: 250 }, (_, index) => person(index + 1)),
    );
  });

  it('two threads opening together read every page once', async () => {
    roster = { total: 250 };
    const [one, two] = await Promise.all([
      loadSpaceMembers('garden', MEMBER_TOKEN),
      loadSpaceMembers('garden', MEMBER_TOKEN),
    ]);
    expect(pagesAsked()).toEqual([1, 2, 3]);
    expect(two).toEqual(one);
    expect(one).toHaveLength(250);
  });

  it('never gives a visitor the answer a member is waiting for', async () => {
    roster = { total: 150, membersOnly: true };
    const [member, visitor] = await Promise.all([
      loadSpaceMembers('garden', MEMBER_TOKEN),
      loadSpaceMembers('garden', null),
    ]);
    expect(member).toHaveLength(150);
    // The visitor's own request was refused: no members.
    expect(visitor).toEqual([]);
    // Page 1 twice (one each), page 2 for the member only.
    expect(pagesAsked().sort()).toEqual([1, 1, 2]);
    const visitorCalls = fetchMock.mock.calls.filter(
      ([, init]) =>
        (init?.headers as Record<string, string>).Authorization === undefined,
    );
    expect(visitorCalls).toHaveLength(1);
  });

  it('is asked again the next time: nothing is kept between loads', async () => {
    roster = { total: 2 };
    expect(await loadSpaceMembers('garden', MEMBER_TOKEN)).toHaveLength(2);
    roster = { total: 3 };
    expect(await loadSpaceMembers('garden', MEMBER_TOKEN)).toHaveLength(3);
    expect(pagesAsked()).toEqual([1, 1]);
  });

  describe('after a roster on the screen has read the page', () => {
    const NOW = new Date('2026-03-01T10:00:00Z');
    const page1 = '/api/v1/spaces/garden/members?page=1&pageSize=100';
    const asHook = (token: string | null) =>
      sharedGet(
        page1,
        {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        { keepMs: ROSTER_PAGE_REUSE_MS },
      );

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(NOW);
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('takes that page instead of asking again, and reads the pages nobody read', async () => {
      roster = { total: 250 };
      await asHook(MEMBER_TOKEN);
      vi.setSystemTime(NOW.getTime() + ROSTER_PAGE_REUSE_MS - 1);

      const members = await loadSpaceMembers('garden', MEMBER_TOKEN);
      // Page 1 by the roster only; pages 2 and 3 by the thread.
      expect(pagesAsked()).toEqual([1, 2, 3]);
      expect(members).toEqual(
        Array.from({ length: 250 }, (_, index) => person(index + 1)),
      );
    });

    it('asks for itself once that page is too old', async () => {
      roster = { total: 3 };
      await asHook(MEMBER_TOKEN);
      vi.setSystemTime(NOW.getTime() + ROSTER_PAGE_REUSE_MS + 1);

      expect(await loadSpaceMembers('garden', MEMBER_TOKEN)).toHaveLength(3);
      expect(pagesAsked()).toEqual([1, 1]);
    });

    it('never takes a page read with another token, or with none', async () => {
      roster = { total: 3, membersOnly: true };
      await asHook(MEMBER_TOKEN);

      expect(await loadSpaceMembers('garden', 'token-of-other')).toEqual([]);
      expect(await loadSpaceMembers('garden', null)).toEqual([]);
      expect(pagesAsked()).toEqual([1, 1, 1]);
    });

    it('asks for itself after the roster changed', async () => {
      roster = { total: 2 };
      await asHook(MEMBER_TOKEN);
      roster = { total: 3 };
      forgetSharedGets((url) => url.startsWith('/api/v1/spaces/garden/'));

      expect(await loadSpaceMembers('garden', MEMBER_TOKEN)).toHaveLength(3);
      expect(pagesAsked()).toEqual([1, 1]);
    });
  });

  it('fails when the request itself fails, as before', async () => {
    const offline = new TypeError('offline-sentinel');
    fetchMock.mockRejectedValue(offline);
    await expect(loadSpaceMembers('garden', MEMBER_TOKEN)).rejects.toBe(
      offline,
    );
  });
});
