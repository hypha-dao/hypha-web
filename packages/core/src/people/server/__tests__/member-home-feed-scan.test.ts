import { describe, expect, it, vi } from 'vitest';

import type { ScheduledItem } from '../../../schedule/types';
import { MEMBER_HOME_PINNED_SPACE_SLUGS } from '../../member-home-feed';
import {
  callOccurrencesInWindow,
  collectPages,
  memberHomeQuestsFromRows,
  pinThenFill,
} from '../member-home-feed-scan';

function rows(offset: number, count: number) {
  return Array.from({ length: count }, (_, index) => offset + index);
}

describe('collectPages', () => {
  it('keeps reading when a full page is filtered out entirely', async () => {
    // Rows 0–199 are settled (voted or closed); the open one sits on page two.
    const readPage = vi.fn(async (offset: number, limit: number) =>
      offset >= 450 ? [] : rows(offset, Math.min(limit, 450 - offset)),
    );
    const kept = await collectPages({
      pageSize: 200,
      maxPages: 10,
      readPage,
      keep: (page) => page.filter((row) => row === 987),
    });
    expect(kept).toEqual([]);
    expect(readPage.mock.calls.map(([offset]) => offset)).toEqual([
      0, 200, 400,
    ]);

    const found = await collectPages({
      pageSize: 200,
      maxPages: 10,
      readPage: async (offset, limit) =>
        rows(offset, limit).filter((row) => row < 1_000),
      keep: (page) => page.filter((row) => row === 987),
    });
    expect(found).toEqual([987]);
  });

  it('stops once enough is kept, on a short page, or at the page cap', async () => {
    const enoughRead = vi.fn(async (offset: number, limit: number) =>
      rows(offset, limit),
    );
    const enough = await collectPages({
      pageSize: 12,
      maxPages: 5,
      readPage: enoughRead,
      keep: (page) => page.filter((row) => row % 10 === 0),
      enough: (kept) => kept.length >= 3,
    });
    expect(enough).toEqual([0, 10, 20]);
    expect(enoughRead).toHaveBeenCalledTimes(2);

    const capped = vi.fn(async (offset: number, limit: number) =>
      rows(offset, limit),
    );
    await collectPages({
      pageSize: 5,
      maxPages: 3,
      readPage: capped,
      keep: () => [],
    });
    expect(capped).toHaveBeenCalledTimes(3);

    const short = vi.fn(async (offset: number) =>
      offset === 0 ? rows(0, 2) : [],
    );
    await collectPages({
      pageSize: 5,
      maxPages: 3,
      readPage: short,
      keep: (page) => page,
    });
    expect(short).toHaveBeenCalledTimes(1);
  });
});

describe('callOccurrencesInWindow', () => {
  const series: ScheduledItem = {
    id: 4321,
    spaceId: 1,
    creatorId: 1,
    title: 'Night shift sync',
    description: null,
    type: 'call',
    startsAt: new Date('2026-11-10T23:30:00.000Z'),
    endsAt: new Date('2026-11-11T00:30:00.000Z'),
    allDay: false,
    timezone: 'UTC',
    location: null,
    meetingUrl: null,
    color: null,
    recurrenceRule: 'FREQ=DAILY',
    recurrenceUntil: new Date('2026-11-14T23:59:00.000Z'),
    matrixRoomId: null,
    matrixAutoLink: true,
    reminderMinutesBefore: null,
    coherenceId: null,
    createdAt: new Date('2026-11-01T00:00:00.000Z'),
    updatedAt: new Date('2026-11-01T00:00:00.000Z'),
  };
  const window = {
    from: new Date('2026-11-15T00:00:00.000Z'),
    to: new Date('2026-11-22T00:00:00.000Z'),
  };

  it('keeps the last occurrence of a series that runs past the window start', () => {
    expect(callOccurrencesInWindow(series, window)).toEqual([
      {
        id: `4321:${Date.parse('2026-11-14T23:30:00.000Z')}`,
        start: new Date('2026-11-14T23:30:00.000Z'),
        end: new Date('2026-11-15T00:30:00.000Z'),
      },
    ]);
  });

  it('leaves out occurrences that ended before the window', () => {
    const earlier = {
      ...series,
      recurrenceUntil: new Date('2026-11-13T23:59:00.000Z'),
    };
    expect(callOccurrencesInWindow(earlier, window)).toEqual([]);
  });
});

describe('pinThenFill with the pinned Spaces for you', () => {
  type Space = { id: number; slug: string; parentId: number | null };
  const collective: Space = {
    id: 94,
    slug: 'hypha-collective',
    parentId: null,
  };
  const flywheel: Space = { id: 844, slug: 'hypha-flywheel', parentId: 94 };
  const energy: Space = { id: 453, slug: 'hypha-energy', parentId: null };
  const other = (id: number): Space => ({
    id,
    slug: `ranked-space-${id}`,
    parentId: null,
  });

  function pick(pinnedRows: Space[], fillRows: Space[], limit = 3) {
    const readFill = vi.fn(async () => fillRows);
    const result = pinThenFill({
      pinned: MEMBER_HOME_PINNED_SPACE_SLUGS,
      limit,
      keyOf: (space) => space.slug,
      readPinned: async () => pinnedRows,
      readFill,
    });
    return { result, readFill };
  }

  it('lists Hypha Collective, Hypha Flywheel (a sub-space) and Hypha Energy in that order', async () => {
    const { result, readFill } = pick(
      [energy, flywheel, collective],
      [other(987_654_321)],
    );
    expect(await result).toEqual([collective, flywheel, energy]);
    expect(readFill).not.toHaveBeenCalled();
  });

  it('fills a missing pinned space from the ranked list', async () => {
    const { result, readFill } = pick(
      [energy, collective],
      [other(987_654_321), other(987_654_322)],
    );
    expect((await result).map((space) => space.slug)).toEqual([
      'hypha-collective',
      'hypha-energy',
      'ranked-space-987654321',
    ]);
    expect(readFill).toHaveBeenCalledWith(1);
  });

  it('does not list a space twice when the ranked list repeats one', async () => {
    const { result } = pick(
      [collective],
      [collective, other(987_654_321), other(987_654_321), other(987_654_322)],
    );
    expect((await result).map((space) => space.id)).toEqual([
      94, 987_654_321, 987_654_322,
    ]);
  });

  it('uses the ranked list alone when no pinned space exists', async () => {
    const { result, readFill } = pick(
      [],
      [other(987_654_321), other(987_654_322), other(987_654_323)],
    );
    expect((await result).map((space) => space.id)).toEqual([
      987_654_321, 987_654_322, 987_654_323,
    ]);
    expect(readFill).toHaveBeenCalledWith(3);
  });

  it('keeps the pinned order within a smaller limit', async () => {
    const { result, readFill } = pick([energy, flywheel, collective], [], 2);
    expect(await result).toEqual([collective, flywheel]);
    expect(readFill).not.toHaveBeenCalled();
  });

  it('reads nothing for a limit of 0', async () => {
    const readPinned = vi.fn(async () => [collective]);
    const readFill = vi.fn(async () => [other(987_654_321)]);
    await expect(
      pinThenFill({
        pinned: MEMBER_HOME_PINNED_SPACE_SLUGS,
        limit: 0,
        keyOf: (space: Space) => space.slug,
        readPinned,
        readFill,
      }),
    ).resolves.toEqual([]);
    expect(readPinned).not.toHaveBeenCalled();
    expect(readFill).not.toHaveBeenCalled();
  });
});

describe('memberHomeQuestsFromRows', () => {
  const VIEWER = 987_654_321;
  const OTHER = 987_654_322;

  it('marks quests the viewer leads and the ones they are a member of', () => {
    const quests = memberHomeQuestsFromRows(
      [
        { id: 1, leadPersonId: VIEWER },
        { id: 2, leadPersonId: OTHER },
        { id: 3, leadPersonId: null },
        { id: 4, leadPersonId: null },
      ],
      [
        { questId: 2, roleLabel: 'Designer' },
        { questId: 3, roleLabel: ' Lead ' },
        { questId: 4, roleLabel: null },
      ],
      VIEWER,
    );
    expect(quests.map((quest) => [quest.id, quest.role])).toEqual([
      [1, 'lead'],
      [2, 'member'],
      [3, 'lead'],
      [4, 'member'],
    ]);
  });

  it('keeps a lead role label from overriding another lead person', () => {
    const [quest] = memberHomeQuestsFromRows(
      [{ id: 1, leadPersonId: OTHER }],
      [{ questId: 1, roleLabel: 'lead' }],
      VIEWER,
    );
    expect(quest?.role).toBe('member');
  });

  it('returns one row per quest, as lead when the viewer also has a member row', () => {
    const quests = memberHomeQuestsFromRows(
      [
        { id: 1, leadPersonId: VIEWER },
        { id: 1, leadPersonId: VIEWER },
      ],
      [
        { questId: 1, roleLabel: 'Member' },
        { questId: 1, roleLabel: null },
      ],
      VIEWER,
    );
    expect(quests).toEqual([{ id: 1, leadPersonId: VIEWER, role: 'lead' }]);
  });
});
