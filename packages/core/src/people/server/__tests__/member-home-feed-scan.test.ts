import { describe, expect, it, vi } from 'vitest';

import type { ScheduledItem } from '../../../schedule/types';
import {
  callOccurrencesInWindow,
  collectPages,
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
