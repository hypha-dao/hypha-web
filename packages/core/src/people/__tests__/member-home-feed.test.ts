import { describe, expect, it } from 'vitest';

import {
  buildMemberHomeCallIcs,
  filterMemberHomeBySpace,
  groupMemberHomeQuests,
  memberHomeCallAction,
  memberHomeCallIcsFileName,
  memberHomeCallPhase,
  memberHomeQuestDate,
  memberHomeQuestProgress,
  matchesMemberHomeQuery,
  memberHomeSpaceFilterOptions,
  memberHomeAdventures,
  memberHomeCallsThisWeek,
  memberHomeMilestoneProgress,
  memberHomeSignalsSince,
  memberHomeVotableSpaceIds,
  memberHomeSpaceMonogram,
  orderMemberHomeCalls,
  proposalTimeLeft,
  rollMemberHomeCallsWindow,
  selectOpenUnvotedProposals,
  sortMemberHomeProposals,
  sortMemberHomeSpaces,
  splitMemberHomeCalls,
  orderMemberHomeQuests,
  sortMemberHomeMilestones,
  sortMemberHomeSignals,
  sortMemberHomeTasks,
  type MemberHomeCall,
  type MemberHomeMilestone,
  type MemberHomeQuest,
  type MemberHomeTask,
} from '../member-home-feed';

const NOW = new Date('2026-11-15T16:20:00.000Z');
const logo = {
  logoUrl: null,
  ecosystemLogoUrlLight: null,
  ecosystemLogoUrlDark: null,
};

function call(overrides: Partial<MemberHomeCall>): MemberHomeCall {
  return {
    id: 'call-1',
    itemId: 1,
    title: 'Build Council',
    description: null,
    type: 'call',
    startsAt: '2026-11-15T18:00:00.000Z',
    endsAt: '2026-11-15T19:00:00.000Z',
    allDay: false,
    timezone: null,
    location: null,
    meetingUrl: null,
    matrixAutoLink: true,
    spaceSlug: 'hypha-platform',
    spaceTitle: 'Hypha Platform',
    spaceLogo: logo,
    ...overrides,
  };
}

function quest(overrides: Partial<MemberHomeQuest>): MemberHomeQuest {
  return {
    id: 1,
    slug: 'quest',
    name: 'Quest',
    status: 'active',
    role: 'member',
    targetDate: null,
    milestones: [],
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-10T10:00:00.000Z',
    spaceSlug: 'hypha',
    spaceTitle: 'Hypha',
    spaceLogo: logo,
    ...overrides,
  };
}

describe('sortMemberHomeSpaces', () => {
  const space = (
    slug: string,
    viewerInteractedAt: string | null,
    lastActivityAt: string | null,
  ) => ({ slug, title: slug, viewerInteractedAt, lastActivityAt });

  it('puts spaces opened on this device first, in visit order', () => {
    const sorted = sortMemberHomeSpaces(
      [
        space('alpha', '2026-11-15T10:00:00Z', '2026-11-15T10:00:00Z'),
        space('beta', null, null),
        space('gamma', null, null),
      ],
      ['gamma', 'beta'],
    );
    expect(sorted.map((item) => item.slug)).toEqual(['gamma', 'beta', 'alpha']);
  });

  it('then orders by the viewer’s own latest action, then by space activity', () => {
    const sorted = sortMemberHomeSpaces([
      space('quiet', null, '2026-11-15T12:00:00Z'),
      space('acted-earlier', '2026-11-10T12:00:00Z', '2026-11-01T12:00:00Z'),
      space('acted-later', '2026-11-14T12:00:00Z', null),
      space('busy', null, '2026-11-15T15:00:00Z'),
    ]);
    expect(sorted.map((item) => item.slug)).toEqual([
      'acted-later',
      'acted-earlier',
      'busy',
      'quiet',
    ]);
  });
});

describe('proposals', () => {
  it('keeps only open proposals the wallet has not voted on', () => {
    const row = (id: number) => ({ id, web3ProposalId: 900_000 + id });
    const core = (endTime: string, extra = {}) => ({
      endTime: new Date(endTime),
      executed: false,
      expired: false,
      ...extra,
    });
    const selected = selectOpenUnvotedProposals(
      [row(1), row(2), row(3), row(4), row(5), row(6), row(7)],
      {
        voted: new Set([900_002]),
        withdrawn: new Set([900_003]),
        cores: new Map([
          [900_001, core('2026-11-20T00:00:00.000Z')],
          [900_002, core('2026-11-18T00:00:00.000Z')],
          [900_004, core('2026-11-19T00:00:00.000Z', { executed: true })],
          [900_005, core('2026-11-19T00:00:00.000Z', { expired: true })],
          [900_006, core('2026-11-15T16:00:00.000Z')],
          [900_007, core('2026-11-16T00:00:00.000Z')],
        ]),
      },
      NOW,
    );
    expect(selected.map((item) => [item.id, item.endsAt])).toEqual([
      [7, '2026-11-16T00:00:00.000Z'],
      [1, '2026-11-20T00:00:00.000Z'],
    ]);
  });

  it('keeps a proposal whose chain read failed, last and without a close time', () => {
    const selected = selectOpenUnvotedProposals(
      [
        { id: 8, web3ProposalId: 900_008 },
        { id: 9, web3ProposalId: 900_009 },
      ],
      {
        voted: new Set(),
        withdrawn: new Set(),
        cores: new Map([
          [
            900_009,
            {
              endTime: new Date('2026-11-17T00:00:00.000Z'),
              executed: false,
              expired: false,
            },
          ],
        ]),
      },
      NOW,
    );
    expect(selected.map((item) => [item.id, item.endsAt])).toEqual([
      [9, '2026-11-17T00:00:00.000Z'],
      [8, null],
    ]);
  });

  it('sorts least time left first and puts an unread close time last', () => {
    const sorted = sortMemberHomeProposals([
      { id: 3, endsAt: null },
      { id: 1, endsAt: '2026-11-20T00:00:00Z' },
      { id: 2, endsAt: '2026-11-16T00:00:00Z' },
    ]);
    expect(sorted.map((item) => item.id)).toEqual([2, 1, 3]);
  });

  it('counts whole days, hours and minutes left, and nothing once closed', () => {
    expect(proposalTimeLeft('2026-11-17T00:35:00.000Z', NOW)).toEqual({
      days: 1,
      hours: 8,
      minutes: 15,
    });
    expect(proposalTimeLeft('2026-11-15T16:19:59.000Z', NOW)).toBeNull();
    expect(proposalTimeLeft(null, NOW)).toBeNull();
  });
});

describe('memberHomeVotableSpaceIds', () => {
  it('keeps only spaces where the viewer has voting power above zero', () => {
    const spaces = [
      { id: 1, slug: 'localscale', web3SpaceId: 901 },
      { id: 2, slug: 'hypha', web3SpaceId: 902 },
      { id: 3, slug: 'unreadable', web3SpaceId: 903 },
      { id: 4, slug: 'off-chain', web3SpaceId: null },
      { id: 5, slug: 'not-read', web3SpaceId: 905 },
    ];
    const powers = new Map<number, bigint | null>([
      [901, 0n],
      [902, 1n],
      [903, null],
    ]);
    expect(memberHomeVotableSpaceIds(spaces, powers)).toEqual([2]);
  });
});

describe('call actions', () => {
  it('offers JOIN only while a joinable call is live', () => {
    const live = call({
      startsAt: '2026-11-15T16:00:00.000Z',
      endsAt: '2026-11-15T17:00:00.000Z',
    });
    expect(memberHomeCallPhase(live, NOW)).toBe('live');
    expect(memberHomeCallAction(live, NOW)).toBe('join');
  });

  it('offers only ADD TO CALENDAR before the start, even with a join link', () => {
    const upcoming = call({ meetingUrl: 'https://meet.example.org/room' });
    expect(memberHomeCallPhase(upcoming, NOW)).toBe('upcoming');
    expect(memberHomeCallAction(upcoming, NOW)).toBe('add-to-calendar');
  });

  it('offers nothing once the call has ended, or when a live call has no room', () => {
    const ended = call({
      startsAt: '2026-11-15T14:00:00.000Z',
      endsAt: '2026-11-15T15:00:00.000Z',
    });
    expect(memberHomeCallAction(ended, NOW)).toBeNull();
    const noRoom = call({
      startsAt: '2026-11-15T16:00:00.000Z',
      endsAt: '2026-11-15T17:00:00.000Z',
      matrixAutoLink: false,
      meetingUrl: null,
    });
    expect(memberHomeCallAction(noRoom, NOW)).toBeNull();
  });

  it('drops ended calls and lists live calls first, then by start time', () => {
    const ordered = orderMemberHomeCalls(
      [
        call({
          id: 'later',
          startsAt: '2026-11-15T19:00:00.000Z',
          endsAt: '2026-11-15T20:00:00.000Z',
        }),
        call({
          id: 'ended',
          startsAt: '2026-11-15T13:00:00.000Z',
          endsAt: '2026-11-15T14:00:00.000Z',
        }),
        call({
          id: 'soon',
          startsAt: '2026-11-15T17:30:00.000Z',
          endsAt: '2026-11-15T18:30:00.000Z',
        }),
        call({
          id: 'live',
          startsAt: '2026-11-15T16:00:00.000Z',
          endsAt: '2026-11-15T17:00:00.000Z',
        }),
      ],
      NOW,
    );
    expect(ordered.map((item) => item.id)).toEqual(['live', 'soon', 'later']);
  });

  it('keeps the calls window until the local day rolls over', () => {
    const local = (day: number, hour: number) =>
      new Date(2026, 10, day, hour, 0, 0, 0);
    const current = {
      from: local(15, 0),
      to: local(22, 0),
    };
    expect(rollMemberHomeCallsWindow(current, local(15, 23))).toBe(current);
    expect(rollMemberHomeCallsWindow(current, local(16, 0))).toEqual({
      from: local(16, 0),
      to: local(23, 0),
    });
  });

  it('splits today from the rest of the week in the viewer’s zone', () => {
    const { today, thisWeek } = splitMemberHomeCalls(
      [
        call({
          id: 'wed',
          startsAt: '2026-11-18T14:00:00.000Z',
          endsAt: '2026-11-18T15:00:00.000Z',
        }),
        call({
          id: 'tonight',
          startsAt: '2026-11-15T19:00:00.000Z',
          endsAt: '2026-11-15T20:00:00.000Z',
        }),
        call({
          id: 'live',
          startsAt: '2026-11-15T16:00:00.000Z',
          endsAt: '2026-11-15T17:00:00.000Z',
        }),
      ],
      NOW,
      'UTC',
    );
    expect(today.map((item) => item.id)).toEqual(['live', 'tonight']);
    expect(thisWeek.map((item) => item.id)).toEqual(['wed']);
  });
});

describe('quests', () => {
  it('shows the next open milestone due date, else the quest target', () => {
    expect(
      memberHomeQuestDate(
        quest({
          targetDate: '2026-11-28',
          milestones: [
            { status: 'done', dueDate: '2026-11-01' },
            { status: 'in_progress', dueDate: '2026-11-17' },
          ],
        }),
      ),
    ).toEqual({ kind: 'due', date: '2026-11-17' });
    expect(
      memberHomeQuestDate(
        quest({
          targetDate: '2026-11-28',
          milestones: [{ status: 'in_progress', dueDate: null }],
        }),
      ),
    ).toEqual({ kind: 'target', date: '2026-11-28' });
    expect(memberHomeQuestDate(quest({ targetDate: null }))).toBeNull();
  });

  it('shows when a quest was proposed or completed', () => {
    expect(memberHomeQuestDate(quest({ status: 'proposed' }))).toEqual({
      kind: 'proposed',
      at: '2026-11-01T10:00:00.000Z',
    });
    expect(memberHomeQuestDate(quest({ status: 'completed' }))).toEqual({
      kind: 'completed',
      at: '2026-11-10T10:00:00.000Z',
    });
  });

  it('reports milestone X of Y and a proposed quest as not started', () => {
    const milestones = [
      { status: 'done', dueDate: null },
      { status: 'in_progress', dueDate: null },
      { status: 'not_started', dueDate: null },
    ];
    expect(memberHomeQuestProgress(quest({ milestones }))).toEqual({
      current: 2,
      total: 3,
      percent: 67,
      notStarted: false,
    });
    expect(
      memberHomeQuestProgress(quest({ status: 'proposed', milestones })),
    ).toMatchObject({ notStarted: true, percent: 0 });
    expect(
      memberHomeQuestProgress(quest({ status: 'completed', milestones })),
    ).toMatchObject({ current: 3, total: 3, percent: 100 });
  });

  it('groups active (with paused), proposed and completed, and leaves archived out', () => {
    const groups = groupMemberHomeQuests([
      quest({ id: 1, name: 'Later', targetDate: '2026-11-28' }),
      quest({
        id: 2,
        name: 'Paused',
        status: 'paused',
        targetDate: '2026-11-20',
      }),
      quest({ id: 3, name: 'Idea', status: 'proposed' }),
      quest({ id: 5, name: 'Done', status: 'completed' }),
      quest({ id: 6, name: 'Gone', status: 'archived' }),
    ]);
    expect(groups.active.map((item) => item.id)).toEqual([2, 1]);
    expect(groups.proposed.map((item) => item.id)).toEqual([3]);
    expect(groups.completed.map((item) => item.id)).toEqual([5]);
  });

  it('puts the closest due or target date first in every bucket, undated last', () => {
    const groups = groupMemberHomeQuests([
      quest({ id: 1, name: 'B undated' }),
      quest({ id: 2, name: 'Target', targetDate: '2026-12-20' }),
      quest({
        id: 3,
        name: 'Milestone',
        targetDate: '2027-01-30',
        milestones: [
          { status: 'done', dueDate: '2026-10-01' },
          { status: 'in_progress', dueDate: '2026-11-18' },
        ],
      }),
      quest({ id: 4, name: 'Overdue', targetDate: '2026-11-01' }),
      quest({ id: 5, name: 'A undated' }),
      quest({
        id: 6,
        name: 'Late idea',
        status: 'proposed',
        targetDate: '2027-02-01',
      }),
      quest({ id: 7, name: 'No-date idea', status: 'proposed' }),
      quest({
        id: 8,
        name: 'Soon idea',
        status: 'proposed',
        targetDate: '2026-12-01',
      }),
      quest({
        id: 9,
        name: 'Late done',
        status: 'completed',
        targetDate: '2026-12-31',
      }),
      quest({
        id: 10,
        name: 'Early done',
        status: 'completed',
        targetDate: '2026-10-31',
      }),
    ]);
    expect(groups.active.map((item) => item.id)).toEqual([4, 3, 2, 5, 1]);
    expect(groups.proposed.map((item) => item.id)).toEqual([8, 6, 7]);
    expect(groups.completed.map((item) => item.id)).toEqual([10, 9]);
  });
});

describe('space chips and filter', () => {
  const rows = [
    {
      id: 1,
      spaceSlug: 'tokenomics',
      spaceTitle: 'Hypha Tokenomics',
      spaceLogo: logo,
    },
    { id: 2, spaceSlug: 'hypha', spaceTitle: 'Hypha', spaceLogo: logo },
    {
      id: 3,
      spaceSlug: 'tokenomics',
      spaceTitle: 'Hypha Tokenomics',
      spaceLogo: logo,
    },
  ];

  it('offers every member space with its row count, spaces with rows first', () => {
    const spaces = [
      { slug: 'zeta', title: 'Zeta Lab', logo },
      { slug: 'tokenomics', title: 'Hypha Tokenomics', logo },
      { slug: 'alpha', title: 'Alpha Guild', logo },
      { slug: 'hypha', title: 'Hypha', logo },
    ];
    expect(
      memberHomeSpaceFilterOptions(spaces, rows).map((option) => [
        option.slug,
        option.count,
      ]),
    ).toEqual([
      ['hypha', 1],
      ['tokenomics', 2],
      ['alpha', 0],
      ['zeta', 0],
    ]);
  });

  it('scales to many spaces without dropping the ones with no rows', () => {
    const spaces = Array.from({ length: 85 }, (_, index) => ({
      slug: `space-${index}`,
      title: `Space ${String(index).padStart(2, '0')}`,
      logo,
    }));
    const options = memberHomeSpaceFilterOptions(spaces, [
      { spaceSlug: 'space-84', spaceTitle: 'Space 84', spaceLogo: logo },
    ]);
    expect(options).toHaveLength(85);
    expect(options[0]).toMatchObject({ slug: 'space-84', count: 1 });
  });

  it('adds a space that only a row sits in, using the row’s title', () => {
    const options = memberHomeSpaceFilterOptions(
      [{ slug: 'hypha', title: 'Hypha', logo }],
      rows,
    );
    expect(
      options.map((option) => [option.slug, option.title, option.count]),
    ).toEqual([
      ['hypha', 'Hypha', 1],
      ['tokenomics', 'Hypha Tokenomics', 2],
    ]);
  });

  it('matches every word of a search across the given fields', () => {
    const fields = ['Publish the Q4 platform roadmap', 'Hypha Platform'];
    expect(matchesMemberHomeQuery(fields, '')).toBe(true);
    expect(matchesMemberHomeQuery(fields, '  ROADMAP  ')).toBe(true);
    expect(matchesMemberHomeQuery(fields, 'q4 hypha')).toBe(true);
    expect(matchesMemberHomeQuery(fields, 'roadmap tokenomics')).toBe(false);
    expect(matchesMemberHomeQuery([null, undefined], 'x')).toBe(false);
  });

  it('keeps every row for All spaces and only that space’s rows otherwise', () => {
    expect(filterMemberHomeBySpace(rows, null)).toHaveLength(3);
    expect(
      filterMemberHomeBySpace(rows, 'tokenomics').map((row) => row.id),
    ).toEqual([1, 3]);
  });

  it('makes a two-letter monogram for a space without a logo', () => {
    expect(memberHomeSpaceMonogram('Hypha Energy')).toBe('HE');
    expect(memberHomeSpaceMonogram('Flywheel')).toBe('FL');
    expect(memberHomeSpaceMonogram('  ')).toBe('?');
  });
});

describe('buildMemberHomeCallIcs', () => {
  const upcoming = call({
    id: '42:1763229600000',
    title: 'Tokenomics office hours, round 2; open',
    description: 'Open drop-in\nfor contributors',
    startsAt: '2026-11-15T17:30:00.000Z',
    endsAt: '2026-11-15T18:30:00.000Z',
    spaceTitle: 'Hypha Tokenomics',
  });

  it('writes one UTC event with escaped text and the join link', () => {
    const ics = buildMemberHomeCallIcs({
      call: upcoming,
      joinUrl: 'https://app.hypha.earth/en/dho/tokenomics?joinCall=1',
      now: NOW,
    });
    const lines = ics.split('\r\n');
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines).toContain('UID:hypha-call-42-1763229600000@hypha.earth');
    expect(lines).toContain('DTSTAMP:20261115T162000Z');
    expect(lines).toContain('DTSTART:20261115T173000Z');
    expect(lines).toContain('DTEND:20261115T183000Z');
    expect(lines).toContain(
      'SUMMARY:Tokenomics office hours\\, round 2\\; open',
    );
    expect(ics).toContain(
      'URL:https://app.hypha.earth/en/dho/tokenomics?joinCall=1',
    );
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  function allDayLines(
    startsAt: string,
    endsAt: string,
    timezone: string | null = null,
  ) {
    return buildMemberHomeCallIcs({
      call: { ...upcoming, allDay: true, startsAt, endsAt, timezone },
      now: NOW,
    })
      .split('\r\n')
      .filter((line) => line.startsWith('DTSTART') || line.startsWith('DTEND'));
  }

  it('ends a one-day all-day call on the next day, as DTEND is exclusive', () => {
    expect(
      allDayLines('2026-11-20T00:00:00.000Z', '2026-11-20T23:59:59.999Z'),
    ).toEqual(['DTSTART;VALUE=DATE:20261120', 'DTEND;VALUE=DATE:20261121']);
  });

  it('keeps the last day of a multi-day all-day call', () => {
    expect(
      allDayLines('2026-11-20T00:00:00.000Z', '2026-11-22T23:59:59.999Z'),
    ).toEqual(['DTSTART;VALUE=DATE:20261120', 'DTEND;VALUE=DATE:20261123']);
  });

  it('keeps the creator’s days for all-day calls made east or west of UTC', () => {
    // 20–21 November, created at UTC+2 and at UTC-5.
    expect(
      allDayLines('2026-11-19T22:00:00.000Z', '2026-11-21T21:59:59.999Z'),
    ).toEqual(['DTSTART;VALUE=DATE:20261120', 'DTEND;VALUE=DATE:20261122']);
    expect(
      allDayLines('2026-11-20T05:00:00.000Z', '2026-11-22T04:59:59.999Z'),
    ).toEqual(['DTSTART;VALUE=DATE:20261120', 'DTEND;VALUE=DATE:20261122']);
  });

  it('keeps the dates of all-day calls made at UTC+13 and UTC−10 with no stored zone', () => {
    // 20–21 November, created in New Zealand summer time and in Hawaii.
    expect(
      allDayLines('2026-11-19T11:00:00.000Z', '2026-11-21T10:59:59.999Z'),
    ).toEqual(['DTSTART;VALUE=DATE:20261120', 'DTEND;VALUE=DATE:20261122']);
    expect(
      allDayLines('2026-11-20T10:00:00.000Z', '2026-11-22T09:59:59.999Z'),
    ).toEqual(['DTSTART;VALUE=DATE:20261120', 'DTEND;VALUE=DATE:20261122']);
  });

  it('dates UTC+14 and UTC−12 all-day calls from their stored zone', () => {
    // 20–21 November at UTC+14 (Kiritimati) and UTC−12.
    expect(
      allDayLines(
        '2026-11-19T10:00:00.000Z',
        '2026-11-21T09:59:59.999Z',
        'Pacific/Kiritimati',
      ),
    ).toEqual(['DTSTART;VALUE=DATE:20261120', 'DTEND;VALUE=DATE:20261122']);
    expect(
      allDayLines(
        '2026-11-20T12:00:00.000Z',
        '2026-11-22T11:59:59.999Z',
        'Etc/GMT+12',
      ),
    ).toEqual(['DTSTART;VALUE=DATE:20261120', 'DTEND;VALUE=DATE:20261122']);
  });

  it('keeps the last day when a DST shift moves the end an hour either way', () => {
    // 1–3 July in Los Angeles (UTC−7), from a series whose first occurrence
    // spanned a DST change: the end sits at 22:59:59.999 or 00:59:59.999.
    for (const zone of ['America/Los_Angeles', null]) {
      expect(
        allDayLines(
          '2026-07-01T07:00:00.000Z',
          '2026-07-04T05:59:59.999Z',
          zone,
        ),
      ).toEqual(['DTSTART;VALUE=DATE:20260701', 'DTEND;VALUE=DATE:20260704']);
      expect(
        allDayLines(
          '2026-07-01T07:00:00.000Z',
          '2026-07-04T07:59:59.999Z',
          zone,
        ),
      ).toEqual(['DTSTART;VALUE=DATE:20260701', 'DTEND;VALUE=DATE:20260704']);
    }
  });

  it('dates a stored-zone call whose end is the next midnight', () => {
    expect(
      allDayLines(
        '2026-07-01T07:00:00.000Z',
        '2026-07-02T07:00:00.000Z',
        'America/Los_Angeles',
      ),
    ).toEqual(['DTSTART;VALUE=DATE:20260701', 'DTEND;VALUE=DATE:20260702']);
  });

  it('falls back to the UTC reading when the stored zone is not a real zone', () => {
    expect(
      allDayLines(
        '2026-11-20T00:00:00.000Z',
        '2026-11-20T23:59:59.999Z',
        'Not/AZone',
      ),
    ).toEqual(['DTSTART;VALUE=DATE:20261120', 'DTEND;VALUE=DATE:20261121']);
  });

  it('reads an exclusive midnight end the same way', () => {
    expect(
      allDayLines('2026-11-20T00:00:00.000Z', '2026-11-21T00:00:00.000Z'),
    ).toEqual(['DTSTART;VALUE=DATE:20261120', 'DTEND;VALUE=DATE:20261121']);
  });

  it('folds long lines to 75 octets', () => {
    const ics = buildMemberHomeCallIcs({
      call: { ...upcoming, description: 'x'.repeat(300) },
      now: NOW,
    });
    const encoder = new TextEncoder();
    for (const line of ics.split('\r\n')) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(ics).toContain('\r\n x');
  });

  it('names the file after the call', () => {
    expect(memberHomeCallIcsFileName('Build Council: weekly!')).toBe(
      'build-council-weekly.ics',
    );
    expect(memberHomeCallIcsFileName('***')).toBe('call.ics');
    expect(memberHomeCallIcsFileName(`--${'-'.repeat(50_000)}x`)).toBe('x.ics');
    expect(memberHomeCallIcsFileName(`${'a'.repeat(59)} b`)).toBe(
      `${'a'.repeat(59)}.ics`,
    );
  });
});

describe('memberHomeSignalsSince', () => {
  it('starts the signals window exactly 7 days before now', () => {
    expect(memberHomeSignalsSince(NOW).toISOString()).toBe(
      '2026-11-08T16:20:00.000Z',
    );
  });
});

describe('My adventures', () => {
  const milestone: MemberHomeMilestone = {
    id: 987_654_321,
    name: 'Draft the energy-sharing pilot',
    status: 'in_progress',
    dueDate: '2026-11-20',
    questSlug: 'solar-pilot',
    questName: 'Solar pilot',
    tasks: { total: 4, done: 1 },
    spaceSlug: 'hypha-energy',
    spaceTitle: 'Hypha Energy',
    spaceLogo: logo,
  };
  const task: MemberHomeTask = {
    id: 987_654_322,
    slug: 'meter-survey',
    title: 'Survey the meters',
    status: 'todo',
    milestoneName: 'Draft the energy-sharing pilot',
    milestoneDueDate: '2026-11-20',
    questSlug: 'solar-pilot',
    questName: 'Solar pilot',
    updatedAt: '2026-11-14T10:00:00.000Z',
    spaceSlug: 'hypha-energy',
    spaceTitle: 'Hypha Energy',
    spaceLogo: logo,
  };

  it('lists active quests, then milestones, then tasks, and counts all three', () => {
    const adventures = memberHomeAdventures({
      quests: [
        quest({ id: 1, status: 'active' }),
        quest({ id: 2, status: 'paused' }),
        quest({ id: 3, status: 'proposed' }),
        quest({ id: 4, status: 'completed' }),
      ],
      milestones: [milestone],
      tasks: [task],
    });
    expect(adventures.quests.map((entry) => entry.id)).toEqual([1]);
    expect(adventures.milestones).toEqual([milestone]);
    expect(adventures.tasks).toEqual([task]);
    expect(adventures.total).toBe(3);
  });

  it('counts nothing when the viewer has no adventures', () => {
    expect(
      memberHomeAdventures({ quests: [], milestones: [], tasks: [] }).total,
    ).toBe(0);
  });

  it('puts quests the viewer leads before the ones they are a member of on Home', () => {
    const adventures = memberHomeAdventures({
      quests: [
        quest({ id: 1, name: 'Alpha', role: 'member' }),
        quest({ id: 2, name: 'Beta', role: 'lead' }),
        quest({ id: 3, name: 'Gamma', role: 'member' }),
        quest({ id: 4, name: 'Delta', role: 'lead' }),
      ],
      milestones: [],
      tasks: [],
    });
    expect(adventures.quests.map((entry) => entry.id)).toEqual([2, 4, 1, 3]);
  });

  it('orders SEE ALL quests leads first, each under way, proposed, then completed', () => {
    expect(
      orderMemberHomeQuests([
        quest({ id: 1, status: 'completed', role: 'lead' }),
        quest({ id: 2, status: 'active', role: 'member' }),
        quest({ id: 3, status: 'proposed', role: 'lead' }),
        quest({ id: 4, status: 'active', role: 'lead' }),
        quest({ id: 5, status: 'proposed', role: 'member' }),
      ]).map((entry) => entry.id),
    ).toEqual([4, 3, 1, 2, 5]);
  });

  it('measures milestone progress from its done tasks', () => {
    expect(memberHomeMilestoneProgress(milestone)).toBe(25);
    expect(memberHomeMilestoneProgress({ tasks: { total: 0, done: 0 } })).toBe(
      0,
    );
    expect(memberHomeMilestoneProgress({ tasks: { total: 2, done: 5 } })).toBe(
      100,
    );
  });
});

describe('closest due date first', () => {
  const base = {
    id: 0,
    name: 'Milestone',
    status: 'not_started',
    questSlug: 'quest',
    questName: 'Quest',
    tasks: { total: 0, done: 0 },
    spaceSlug: 'hypha',
    spaceTitle: 'Hypha',
    spaceLogo: logo,
  } satisfies Omit<MemberHomeMilestone, 'dueDate'>;

  it('orders milestones by due date, overdue first, undated last, ties as given', () => {
    const sorted = sortMemberHomeMilestones([
      { ...base, id: 1, dueDate: null },
      { ...base, id: 2, dueDate: '2026-12-01' },
      { ...base, id: 3, dueDate: '2026-11-02' },
      { ...base, id: 4, dueDate: '2026-12-01' },
      { ...base, id: 5, dueDate: 'not-a-date' },
    ]);
    expect(sorted.map((item) => item.id)).toEqual([3, 2, 4, 1, 5]);
  });

  it('orders tasks by their milestone due date, undated last, ties as given', () => {
    const sorted = sortMemberHomeTasks([
      { id: 1, milestoneDueDate: null },
      { id: 2, milestoneDueDate: '2026-11-20' },
      { id: 3, milestoneDueDate: '2026-11-10' },
      { id: 4, milestoneDueDate: '2026-11-20' },
    ]);
    expect(sorted.map((item) => item.id)).toEqual([3, 2, 4, 1]);
  });

  it('puts signals with the closest deadline first, then the rest newest first', () => {
    const sorted = sortMemberHomeSignals([
      { id: 1, dueAt: null, createdAt: '2026-11-15T10:00:00.000Z' },
      {
        id: 2,
        dueAt: '2026-11-25T12:00:00.000Z',
        createdAt: '2026-11-10T10:00:00.000Z',
      },
      { id: 3, dueAt: null, createdAt: '2026-11-15T12:00:00.000Z' },
      {
        id: 4,
        dueAt: '2026-11-12T12:00:00.000Z',
        createdAt: '2026-11-09T10:00:00.000Z',
      },
    ]);
    expect(sorted.map((item) => item.id)).toEqual([4, 2, 3, 1]);
  });

  it('sorts milestones and tasks on Home through My adventures', () => {
    const adventures = memberHomeAdventures({
      quests: [],
      milestones: [
        { ...base, id: 1, dueDate: '2026-12-01' },
        { ...base, id: 2, dueDate: '2026-11-01' },
      ],
      tasks: [
        {
          id: 3,
          slug: 'later',
          title: 'Later',
          status: 'todo',
          milestoneName: 'M',
          milestoneDueDate: null,
          questSlug: 'quest',
          questName: 'Quest',
          updatedAt: '2026-11-14T10:00:00.000Z',
          spaceSlug: 'hypha',
          spaceTitle: 'Hypha',
          spaceLogo: logo,
        },
        {
          id: 4,
          slug: 'soon',
          title: 'Soon',
          status: 'todo',
          milestoneName: 'M',
          milestoneDueDate: '2026-11-16',
          questSlug: 'quest',
          questName: 'Quest',
          updatedAt: '2026-11-13T10:00:00.000Z',
          spaceSlug: 'hypha',
          spaceTitle: 'Hypha',
          spaceLogo: logo,
        },
      ],
    });
    expect(adventures.milestones.map((item) => item.id)).toEqual([2, 1]);
    expect(adventures.tasks.map((item) => item.id)).toEqual([4, 3]);
  });

  it('keeps leads first on SEE ALL, then status buckets, then closest date', () => {
    expect(
      orderMemberHomeQuests([
        quest({ id: 1, role: 'member', targetDate: '2026-11-16' }),
        quest({ id: 2, role: 'lead', targetDate: '2026-12-30' }),
        quest({ id: 3, role: 'lead', targetDate: '2026-11-20' }),
        quest({
          id: 4,
          role: 'lead',
          status: 'proposed',
          targetDate: '2026-11-17',
        }),
        quest({
          id: 5,
          role: 'member',
          status: 'completed',
          targetDate: '2026-11-01',
        }),
      ]).map((item) => item.id),
    ).toEqual([3, 2, 4, 1, 5]);
  });

  it('lists the coming week of calls by start time', () => {
    const { thisWeek } = splitMemberHomeCalls(
      [
        call({
          id: 'friday',
          startsAt: '2026-11-20T10:00:00.000Z',
          endsAt: '2026-11-20T11:00:00.000Z',
        }),
        call({
          id: 'tuesday',
          startsAt: '2026-11-17T10:00:00.000Z',
          endsAt: '2026-11-17T11:00:00.000Z',
        }),
        call({
          id: 'wednesday',
          startsAt: '2026-11-18T10:00:00.000Z',
          endsAt: '2026-11-18T11:00:00.000Z',
        }),
      ],
      NOW,
      'UTC',
    );
    expect(thisWeek.map((item) => item.id)).toEqual([
      'tuesday',
      'wednesday',
      'friday',
    ]);
  });
});

describe('memberHomeCallsThisWeek', () => {
  it('lists the week from today without ended calls, today first, and marks today', () => {
    const { calls, today } = memberHomeCallsThisWeek(
      [
        call({
          id: 'saturday',
          startsAt: '2026-11-21T10:00:00.000Z',
          endsAt: '2026-11-21T11:00:00.000Z',
        }),
        call({
          id: 'ended',
          startsAt: '2026-11-15T09:00:00.000Z',
          endsAt: '2026-11-15T10:00:00.000Z',
        }),
        call({
          id: 'live',
          startsAt: '2026-11-15T16:00:00.000Z',
          endsAt: '2026-11-15T17:00:00.000Z',
        }),
        call({
          id: 'tonight',
          startsAt: '2026-11-15T19:00:00.000Z',
          endsAt: '2026-11-15T20:00:00.000Z',
        }),
        call({
          id: 'monday',
          startsAt: '2026-11-16T08:00:00.000Z',
          endsAt: '2026-11-16T09:00:00.000Z',
        }),
      ],
      NOW,
      'UTC',
    );
    expect(calls.map((entry) => entry.id)).toEqual([
      'live',
      'tonight',
      'monday',
      'saturday',
    ]);
    expect([...today].sort()).toEqual(['live', 'tonight']);
  });
});
