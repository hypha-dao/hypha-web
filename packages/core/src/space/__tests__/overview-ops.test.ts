import { describe, expect, it } from 'vitest';
import type { ScheduledItem } from '../../schedule/types';
import {
  firstTwoMarkdownParagraphs,
  liquidTreasuryRows,
  selectActiveQuests,
  selectTopSignalsLast7Days,
  selectUpcomingCalls,
} from '../overview-ops';

function scheduledItem(
  overrides: Partial<ScheduledItem> &
    Pick<ScheduledItem, 'id' | 'type' | 'title' | 'startsAt' | 'endsAt'>,
): ScheduledItem {
  return {
    spaceId: 1,
    creatorId: 1,
    description: null,
    allDay: false,
    timezone: 'UTC',
    location: null,
    meetingUrl: null,
    color: null,
    recurrenceRule: null,
    recurrenceUntil: null,
    matrixRoomId: null,
    matrixAutoLink: false,
    reminderMinutesBefore: null,
    coherenceId: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('firstTwoMarkdownParagraphs', () => {
  it('returns heading and body, skipping a leading heading line', () => {
    expect(
      firstTwoMarkdownParagraphs(
        '# Mission\n\nWe grow food together.\n\nEveryone is welcome.',
      ),
    ).toEqual({
      heading: 'We grow food together.',
      body: 'Everyone is welcome.',
    });
  });

  it('returns heading only when there is a single paragraph', () => {
    expect(firstTwoMarkdownParagraphs('Only this.')).toEqual({
      heading: 'Only this.',
      body: '',
    });
  });
});

describe('selectUpcomingCalls', () => {
  const now = new Date(2026, 5, 15, 12, 0, 0);

  it('keeps live and future calls and meetings, sorted by start, capped at 3', () => {
    const rows = selectUpcomingCalls(
      [
        scheduledItem({
          id: 1,
          type: 'event',
          title: 'Not a call',
          startsAt: new Date(2026, 5, 15, 13, 0, 0),
          endsAt: new Date(2026, 5, 15, 14, 0, 0),
        }),
        scheduledItem({
          id: 2,
          type: 'call',
          title: 'Ended this morning',
          startsAt: new Date(2026, 5, 15, 8, 0, 0),
          endsAt: new Date(2026, 5, 15, 9, 0, 0),
        }),
        scheduledItem({
          id: 3,
          type: 'call',
          title: 'Live now',
          startsAt: new Date(2026, 5, 15, 11, 0, 0),
          endsAt: new Date(2026, 5, 15, 13, 0, 0),
        }),
        scheduledItem({
          id: 4,
          type: 'meeting',
          title: 'Tomorrow meeting',
          startsAt: new Date(2026, 5, 16, 10, 0, 0),
          endsAt: new Date(2026, 5, 16, 11, 0, 0),
        }),
        scheduledItem({
          id: 5,
          type: 'call',
          title: 'Later today',
          startsAt: new Date(2026, 5, 15, 18, 0, 0),
          endsAt: new Date(2026, 5, 15, 19, 0, 0),
        }),
        scheduledItem({
          id: 6,
          type: 'call',
          title: 'Next week extra',
          startsAt: new Date(2026, 5, 22, 10, 0, 0),
          endsAt: new Date(2026, 5, 22, 11, 0, 0),
        }),
      ],
      now,
      3,
    );
    expect(rows.map((row) => row.title)).toEqual([
      'Live now',
      'Later today',
      'Tomorrow meeting',
    ]);
  });

  it('excludes non-call calendar types', () => {
    expect(
      selectUpcomingCalls(
        [
          scheduledItem({
            id: 9,
            type: 'booking',
            title: 'Booking',
            startsAt: new Date(2026, 5, 15, 18, 0, 0),
            endsAt: new Date(2026, 5, 15, 19, 0, 0),
          }),
        ],
        now,
      ),
    ).toEqual([]);
  });
});

describe('selectActiveQuests', () => {
  it('keeps active quests, nearest target first, undated last, capped at 2', () => {
    const rows = selectActiveQuests(
      [
        { status: 'completed', targetDate: '2026-06-01', name: 'Done' },
        { status: 'active', targetDate: '2026-07-01', name: 'July' },
        { status: 'active', targetDate: null, name: 'No date' },
        { status: 'active', targetDate: '2026-06-20', name: 'June' },
        { status: 'paused', targetDate: '2026-06-02', name: 'Paused' },
      ],
      2,
    );
    expect(rows.map((row) => row.name)).toEqual(['June', 'July']);
  });
});

describe('selectTopSignalsLast7Days', () => {
  const nowMs = Date.parse('2026-06-15T12:00:00.000Z');

  it('filters to the last 7 days, drops archived, ranks by net vote then newest', () => {
    const rows = selectTopSignalsLast7Days(
      [
        {
          title: 'Old',
          archived: false,
          createdAt: '2026-06-01T12:00:00.000Z',
          upvotes: { netVoteCount: 99 },
        },
        {
          title: 'Archived',
          archived: true,
          createdAt: '2026-06-14T12:00:00.000Z',
          upvotes: { netVoteCount: 40 },
        },
        {
          title: 'Low',
          archived: false,
          createdAt: '2026-06-14T08:00:00.000Z',
          upvotes: { netVoteCount: 2 },
        },
        {
          title: 'Tied older',
          archived: false,
          createdAt: '2026-06-13T12:00:00.000Z',
          upvotes: { netVoteCount: 5 },
        },
        {
          title: 'Tied newer',
          archived: false,
          createdAt: '2026-06-14T12:00:00.000Z',
          upvotes: { netVoteCount: 5 },
        },
      ],
      nowMs,
      2,
    );
    expect(rows.map((row) => row.title)).toEqual(['Tied newer', 'Tied older']);
  });
});

describe('liquidTreasuryRows', () => {
  it('always returns USDC, EURC, ETH and zeros missing amounts', () => {
    expect(
      liquidTreasuryRows([
        { symbol: 'usdc', value: 12.5, usdEqual: 12.5 },
        { symbol: 'HYPHA', value: 100, usdEqual: 50 },
      ]),
    ).toEqual([
      { symbol: 'USDC', value: 12.5, usdEqual: 12.5 },
      { symbol: 'EURC', value: 0, usdEqual: 0 },
      { symbol: 'ETH', value: 0, usdEqual: 0 },
    ]);
  });
});
