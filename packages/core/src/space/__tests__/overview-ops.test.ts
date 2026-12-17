import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ScheduledItem } from '../../schedule/types';
import {
  firstTwoMarkdownParagraphs,
  isLocalCalendarDay,
  isUpcomingCallJoinable,
  liquidTreasuryRows,
  liquidTreasuryTotalUsd,
  missionStatAmount,
  nextNowRefreshDelayMs,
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

  it('keeps body text that follows an ATX heading in the same chunk', () => {
    expect(
      firstTwoMarkdownParagraphs('# Mission\nWe grow food together.'),
    ).toEqual({
      heading: 'We grow food together.',
      body: '',
    });
  });

  it('strips markdown marks from heading and body', () => {
    expect(
      firstTwoMarkdownParagraphs(
        '**Grow food** with [neighbors](https://example.org)\n\nJoin us.',
      ),
    ).toEqual({
      heading: 'Grow food with neighbors',
      body: 'Join us.',
    });
  });

  it('skips a marker-only paragraph so it does not become the heading', () => {
    expect(firstTwoMarkdownParagraphs('***\n\nWe grow food together.')).toEqual(
      {
        heading: 'We grow food together.',
        body: '',
      },
    );
  });

  it('keeps hyphens and underscores inside words', () => {
    expect(
      firstTwoMarkdownParagraphs(
        'A well-known foo_bar space.\n\nEveryone is welcome.',
      ),
    ).toEqual({
      heading: 'A well-known foo_bar space.',
      body: 'Everyone is welcome.',
    });
  });

  it('unwraps underscore emphasis at word edges', () => {
    expect(firstTwoMarkdownParagraphs('_welcome_')).toEqual({
      heading: 'welcome',
      body: '',
    });
    expect(firstTwoMarkdownParagraphs('__welcome__')).toEqual({
      heading: 'welcome',
      body: '',
    });
  });

  it('keeps in-word underscores between Unicode letters', () => {
    expect(firstTwoMarkdownParagraphs('été_à_école')).toEqual({
      heading: 'été_à_école',
      body: '',
    });
  });

  it('keeps in-word underscores between non-BMP letters', () => {
    expect(firstTwoMarkdownParagraphs('𐐀_𐐀_𐐀')).toEqual({
      heading: '𐐀_𐐀_𐐀',
      body: '',
    });
  });

  it('unwraps unmatched underscore openers in linear time', () => {
    const source = '_a '.repeat(20_000);
    const started = Date.now();
    expect(firstTwoMarkdownParagraphs(source)).toEqual({
      heading: source.trim(),
      body: '',
    });
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('skips a thematic-break line before the heading', () => {
    expect(firstTwoMarkdownParagraphs('---\n\nWe grow food together.')).toEqual(
      {
        heading: 'We grow food together.',
        body: '',
      },
    );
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

  it('includes a call that started yesterday and is still live after midnight', () => {
    const rows = selectUpcomingCalls(
      [
        scheduledItem({
          id: 10,
          type: 'call',
          title: 'Midnight spanning',
          startsAt: new Date(2026, 5, 14, 23, 0, 0),
          endsAt: new Date(2026, 5, 15, 13, 0, 0),
        }),
      ],
      now,
    );
    expect(rows.map((row) => row.title)).toEqual(['Midnight spanning']);
  });
});

describe('nextNowRefreshDelayMs + selectUpcomingCalls', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('drops an ended call and surfaces the 4th when time advances', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
    const items = [
      scheduledItem({
        id: 1,
        type: 'call',
        title: 'Ending soon',
        startsAt: new Date(2026, 5, 15, 11, 0, 0),
        endsAt: new Date(2026, 5, 15, 12, 30, 0),
      }),
      scheduledItem({
        id: 2,
        type: 'call',
        title: 'Later today',
        startsAt: new Date(2026, 5, 15, 18, 0, 0),
        endsAt: new Date(2026, 5, 15, 19, 0, 0),
      }),
      scheduledItem({
        id: 3,
        type: 'meeting',
        title: 'Tomorrow meeting',
        startsAt: new Date(2026, 5, 16, 10, 0, 0),
        endsAt: new Date(2026, 5, 16, 11, 0, 0),
      }),
      scheduledItem({
        id: 4,
        type: 'call',
        title: 'Next week extra',
        startsAt: new Date(2026, 5, 22, 10, 0, 0),
        endsAt: new Date(2026, 5, 22, 11, 0, 0),
      }),
    ];
    let now = new Date();
    let rows = selectUpcomingCalls(items, now, 3);
    expect(rows.map((row) => row.title)).toEqual([
      'Ending soon',
      'Later today',
      'Tomorrow meeting',
    ]);
    const delay = nextNowRefreshDelayMs(
      now.getTime(),
      rows.map((row) => row.end.getTime()),
    );
    expect(delay).toBe(60_000);
    vi.advanceTimersByTime(30 * 60 * 1000);
    now = new Date();
    rows = selectUpcomingCalls(items, now, 3);
    expect(rows.map((row) => row.title)).toEqual([
      'Later today',
      'Tomorrow meeting',
      'Next week extra',
    ]);
  });

  it('caps a delay beyond the 32-bit setTimeout range at 60s', () => {
    const nowMs = Date.parse('2026-06-15T12:00:00.000Z');
    expect(nextNowRefreshDelayMs(nowMs, [nowMs + 2 ** 31 + 1_000])).toBe(
      60_000,
    );
  });

  it('keeps a delay that crosses midnight when it is under 60s', () => {
    const nowMs = new Date(2026, 5, 15, 23, 59, 50).getTime();
    const endMs = new Date(2026, 5, 16, 0, 0, 10).getTime();
    expect(nextNowRefreshDelayMs(nowMs, [endMs])).toBe(20_000);
  });
});

describe('isUpcomingCallJoinable', () => {
  it('shows JOIN for a 23:00–01:00 call viewed at 00:30', () => {
    const start = new Date(2026, 5, 14, 23, 0, 0);
    const end = new Date(2026, 5, 15, 1, 0, 0);
    const now = new Date(2026, 5, 15, 0, 30, 0);
    expect(isLocalCalendarDay(start, now)).toBe(false);
    expect(
      isUpcomingCallJoinable(
        start,
        end,
        { type: 'call', matrixAutoLink: true },
        now,
      ),
    ).toBe(true);
  });
});

describe('isLocalCalendarDay', () => {
  it('compares calendar days in America/New_York, not UTC', () => {
    const evening = new Date('2026-06-16T03:00:00.000Z');
    const afterMidnight = new Date('2026-06-16T05:00:00.000Z');
    expect(isLocalCalendarDay(evening, afterMidnight, 'America/New_York')).toBe(
      false,
    );
    expect(isLocalCalendarDay(evening, evening, 'America/New_York')).toBe(true);
  });
});

describe('missionStatAmount', () => {
  it('returns null when the source errored with no payload', () => {
    expect(missionStatAmount(new Error('quests failed'), false, 0)).toBeNull();
  });

  it('returns 0 after a successful empty response', () => {
    expect(missionStatAmount(undefined, true, 0)).toBe(0);
  });

  it('keeps 0 when a refresh errors after a successful empty roster', () => {
    const emptyRoster: number[] | undefined = [];
    expect(emptyRoster !== undefined).toBe(true);
    expect(
      missionStatAmount(
        new Error('refresh failed'),
        emptyRoster !== undefined,
        emptyRoster.length,
      ),
    ).toBe(0);
  });

  it('treats undefined data as no payload, not a zero count', () => {
    const missing: number[] | undefined = undefined;
    expect(missing !== undefined).toBe(false);
    expect(
      missionStatAmount(
        new Error('refresh failed'),
        missing !== undefined,
        missing?.length ?? 0,
      ),
    ).toBeNull();
  });
});

describe('selectActiveQuests', () => {
  it('keeps active quests, most recently updated first, capped at 2', () => {
    const rows = selectActiveQuests(
      [
        {
          status: 'completed',
          latestUpdateAt: '2026-07-01T00:00:00.000Z',
          name: 'Done',
        },
        {
          status: 'active',
          latestUpdateAt: '2026-06-10T00:00:00.000Z',
          name: 'Older',
        },
        {
          status: 'active',
          latestUpdateAt: '2026-06-20T00:00:00.000Z',
          name: 'Newer',
        },
        {
          status: 'active',
          updatedAt: '2026-06-15T00:00:00.000Z',
          name: 'Fallback',
        },
        {
          status: 'paused',
          latestUpdateAt: '2026-06-30T00:00:00.000Z',
          name: 'Paused',
        },
      ],
      2,
    );
    expect(rows.map((row) => row.name)).toEqual(['Newer', 'Fallback']);
  });

  it('does not prefer nearest targetDate over latest activity', () => {
    const rows = selectActiveQuests(
      [
        {
          status: 'active',
          targetDate: '2026-06-01',
          latestUpdateAt: '2026-01-01T00:00:00.000Z',
          name: 'Soon',
        },
        {
          status: 'active',
          targetDate: '2026-12-01',
          latestUpdateAt: '2026-06-20T00:00:00.000Z',
          name: 'Later',
        },
      ],
      2,
    );
    expect(rows.map((row) => row.name)).toEqual(['Later', 'Soon']);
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

  it('sums headline total from liquid rows only, ignoring HYPHA', () => {
    const rows = liquidTreasuryRows([
      { symbol: 'USDC', value: 100, usdEqual: 100 },
      { symbol: 'HYPHA', value: 100, usdEqual: 100 },
    ]);
    expect(liquidTreasuryTotalUsd(rows)).toBe(100);
  });
});
