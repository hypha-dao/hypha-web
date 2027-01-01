import { describe, expect, it, vi } from 'vitest';

import type { ScheduledItem } from '../../../schedule/types';
import { MEMBER_HOME_SUGGESTED_SPACE_SLUGS } from '../../member-home-feed';
import {
  callOccurrencesInWindow,
  collectPages,
  memberHomeQuestsFromRows,
  readEveryRow,
  readProposalVotesTwice,
  requireVotesRead,
  rowsInKeyOrder,
  type ProposalVotesRead,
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

  it('says so when it stops at the page cap with rows still unread, and only then', async () => {
    const truncated = vi.fn();
    // Every page full: the cap is what stops the scan.
    await collectPages({
      pageSize: 5,
      maxPages: 3,
      readPage: async (offset, limit) => rows(offset, limit),
      keep: (page) => page,
      onTruncated: truncated,
    });
    expect(truncated).toHaveBeenCalledTimes(1);

    // A short page ends the list: it was read whole.
    truncated.mockClear();
    await collectPages({
      pageSize: 5,
      maxPages: 3,
      readPage: async (offset, limit) =>
        rows(offset, limit).filter((row) => row < 12),
      keep: (page) => page,
      onTruncated: truncated,
    });
    expect(truncated).not.toHaveBeenCalled();

    // The caller has enough: what is left unread is not missing.
    await collectPages({
      pageSize: 5,
      maxPages: 1,
      readPage: async (offset, limit) => rows(offset, limit),
      keep: (page) => page,
      enough: (kept) => kept.length >= 5,
      onTruncated: truncated,
    });
    expect(truncated).not.toHaveBeenCalled();
  });
});

describe('readEveryRow', () => {
  const quest = (id: number) => ({ id, name: `Quest ${id}` });
  /** `total` quests, newest id first, a page at a time. */
  const reader = (total: number) =>
    vi.fn(async ({ limit, offset }: { limit: number; offset: number }) =>
      rows(offset, Math.max(0, Math.min(limit, total - offset))).map((index) =>
        quest(total - index),
      ),
    );

  it('reads past the first page, to the last row', async () => {
    const readPage = reader(450);
    const all = await readEveryRow({ pageSize: 200, maxPages: 50, readPage });
    expect(all).toHaveLength(450);
    expect(all[0]).toEqual(quest(450));
    expect(all.at(-1)).toEqual(quest(1));
    expect(readPage.mock.calls.map(([page]) => page)).toEqual([
      { limit: 200, offset: 0 },
      { limit: 200, offset: 200 },
      { limit: 200, offset: 400 },
    ]);
  });

  it('asks once for a list that fits the first page', async () => {
    const readPage = reader(37);
    expect(
      await readEveryRow({ pageSize: 200, maxPages: 50, readPage }),
    ).toHaveLength(37);
    expect(readPage).toHaveBeenCalledTimes(1);
  });

  it('asks once more for a list that is exactly one page, and finds nothing more', async () => {
    const readPage = reader(200);
    expect(
      await readEveryRow({ pageSize: 200, maxPages: 50, readPage }),
    ).toHaveLength(200);
    expect(readPage).toHaveBeenCalledTimes(2);
  });

  it('keeps a row once when it moved to a later page while the pages were read', async () => {
    const all = await readEveryRow({
      pageSize: 3,
      maxPages: 5,
      readPage: async ({ offset }) =>
        offset === 0
          ? [quest(9), quest(8), quest(7)]
          : offset === 3
          ? [quest(7), quest(6)]
          : [],
    });
    expect(all.map((row) => row.id)).toEqual([9, 8, 7, 6]);
  });

  it('fails when the page cap is reached with rows still unread', async () => {
    await expect(
      readEveryRow({ pageSize: 10, maxPages: 3, readPage: reader(31) }),
    ).rejects.toThrow('not read whole');
    // One row under the cap ends on a short page: read whole.
    await expect(
      readEveryRow({ pageSize: 10, maxPages: 3, readPage: reader(29) }),
    ).resolves.toHaveLength(29);
  });
});

describe('readProposalVotesTwice', () => {
  const answer = (voted: number[], unread: number[]): ProposalVotesRead => ({
    voted: new Set(voted),
    unread: new Set(unread),
  });

  it('answers the votes when every one was read, with one read', async () => {
    const read = vi.fn(async () => answer([11, 13], []));
    const votes = await readProposalVotesTwice([11, 12, 13], read);
    expect([...votes.voted].sort()).toEqual([11, 13]);
    expect(votes.unread.size).toBe(0);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith([11, 12, 13]);
  });

  it('asks again for the votes that were not read, and only for those', async () => {
    const read = vi
      .fn<[number[]], Promise<ProposalVotesRead>>()
      .mockResolvedValueOnce(answer([11], [12, 14]))
      // 12 was voted on after all; 14 was not.
      .mockResolvedValueOnce(answer([12], []));
    const votes = await readProposalVotesTwice([11, 12, 13, 14], read);
    expect([...votes.voted].sort()).toEqual([11, 12]);
    expect(votes.unread.size).toBe(0);
    expect(read.mock.calls).toEqual([[[11, 12, 13, 14]], [[12, 14]]]);
  });

  it('names the votes that are still unread after the second read', async () => {
    const read = vi
      .fn<[number[]], Promise<ProposalVotesRead>>()
      .mockResolvedValueOnce(answer([11], [12, 14]))
      .mockResolvedValueOnce(answer([14], [12]));
    const votes = await readProposalVotesTwice([11, 12, 14], read);
    expect([...votes.voted].sort()).toEqual([11, 14]);
    expect([...votes.unread]).toEqual([12]);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('fails when the read itself fails', async () => {
    const read = vi.fn(async () => {
      throw new Error('rpc down');
    });
    await expect(readProposalVotesTwice([11], read)).rejects.toThrow(
      'rpc down',
    );
  });
});

describe('requireVotesRead', () => {
  const open = [
    { id: 1, web3ProposalId: 11 },
    { id: 2, web3ProposalId: 12 },
  ];

  it('gives the list when the vote of every proposal in it was read', () => {
    expect(requireVotesRead(open, new Set())).toBe(open);
  });

  it('fails when a listed proposal has an unread vote: unread is never "not voted"', () => {
    expect(() => requireVotesRead(open, new Set([12]))).toThrow(
      'votes on 1 open proposal(s) could not be read',
    );
  });

  it('is not failed by an unread vote on a proposal that is not listed', () => {
    // 13 is closed or withdrawn: it is off the list whatever its vote.
    expect(requireVotesRead(open, new Set([13]))).toBe(open);
    expect(requireVotesRead([], new Set([13]))).toEqual([]);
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

describe('rowsInKeyOrder with the spaces Home suggests', () => {
  type Space = { id: number; slug: string };
  const platform: Space = { id: 987_654_321, slug: 'hypha-platform' };
  const energy: Space = { id: 987_654_322, slug: 'hypha-energy' };
  const flywheel: Space = { id: 987_654_323, slug: 'hypha-flywheel' };
  const inOrder = (rows: Space[]) =>
    rowsInKeyOrder(MEMBER_HOME_SUGGESTED_SPACE_SLUGS, rows, (row) => row.slug);

  it('lists Hypha Platform, Hypha Energy and Hypha Flywheel in that order, however they were read', () => {
    expect(inOrder([flywheel, platform, energy])).toEqual([
      platform,
      energy,
      flywheel,
    ]);
  });

  it('leaves out a suggested space that was not read, and puts nothing in its place', () => {
    expect(inOrder([flywheel, platform])).toEqual([platform, flywheel]);
    expect(inOrder([])).toEqual([]);
  });

  it('never lists a space that is not one of the three', () => {
    const other: Space = { id: 987_654_324, slug: 'hypha-collective' };
    expect(inOrder([other, energy])).toEqual([energy]);
  });

  it('lists a space once when it was read twice', () => {
    expect(inOrder([energy, { ...energy }])).toEqual([energy]);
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
