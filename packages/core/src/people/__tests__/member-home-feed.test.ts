import { describe, expect, it } from 'vitest';

import {
  MEMBER_HOME_SIGNAL_ACTIVITY_DAYS,
  MEMBER_HOME_ADVENTURE_FEED_LIMIT,
  MEMBER_HOME_SUGGESTED_SPACE_SLUGS,
  memberHomeAdventuresCutShort,
  memberHomeSuggestedSpaceSlugs,
  MEMBER_HOME_SIGNAL_DAYS,
  MEMBER_HOME_SIGNAL_PAGE_MAX,
  MEMBER_HOME_SIGNAL_PAGE_SIZE,
  MEMBER_HOME_SIGNAL_SORTS,
  MEMBER_HOME_SIGNAL_SORT_DEFAULT,
  MEMBER_HOME_SIGNAL_TIME_FILTERS,
  buildMemberHomeCallIcs,
  filterMemberHomeBySpace,
  filterMemberHomeBySpaces,
  groupMemberHomeQuests,
  isMemberHomePublicSpace,
  memberHomePublicSpaceIds,
  memberHomeAdventureItems,
  memberHomeCallAction,
  memberHomeCallIcsFileName,
  memberHomeCallPhase,
  memberHomeLoadMore,
  memberHomeQuestDate,
  memberHomeQuestProgress,
  matchesMemberHomeQuery,
  memberHomeSpaceFilterOptions,
  memberHomeAdventures,
  memberHomeCallsThisWeek,
  memberHomeMilestoneProgress,
  memberHomeSignalSort,
  memberHomeQueryWords,
  memberHomeSignalCounts,
  memberHomeSignalTimeFilter,
  memberHomeSignalTimeSince,
  memberHomeSignalViewerRelation,
  memberHomeSpaceFilterOptionsFromCounts,
  memberHomeSignalsSince,
  memberHomeVotableSpaceIds,
  memberHomeSpaceMonogram,
  memberHomeWaitingItems,
  orderMemberHomeCalls,
  proposalTimeLeft,
  rollMemberHomeCallsWindow,
  selectMemberHomePlatformItems,
  selectOpenUnvotedProposals,
  sortMemberHomeProposals,
  sortMemberHomeSpaces,
  splitMemberHomeCalls,
  orderMemberHomeQuests,
  sortMemberHomeMilestones,
  sortMemberHomeTasks,
  type MemberHomeCall,
  type MemberHomeMention,
  type MemberHomeMilestone,
  type MemberHomePlatformCandidate,
  type MemberHomePlatformItem,
  type MemberHomeProposal,
  type MemberHomeQuest,
  type MemberHomeSignalGroup,
  type MemberHomeSpaceVisibility,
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

function proposal(overrides: Partial<MemberHomeProposal>): MemberHomeProposal {
  return {
    id: 1,
    slug: 'proposal',
    title: 'Proposal',
    label: null,
    web3ProposalId: 900_001,
    endsAt: null,
    spaceSlug: 'hypha',
    spaceTitle: 'Hypha',
    spaceLogo: logo,
    ...overrides,
  };
}

function mention(overrides: Partial<MemberHomeMention>): MemberHomeMention {
  return {
    id: '$event',
    roomId: '!room:example.org',
    senderName: 'Ada',
    text: 'Can you take a look?',
    timestamp: Date.parse('2026-11-15T12:00:00.000Z'),
    spaceSlug: 'hypha',
    spaceTitle: 'Hypha',
    spaceLogo: logo,
    roomTitle: 'General',
    ...overrides,
  };
}

describe('the spaces Home suggests', () => {
  it('are Hypha Platform, Hypha Energy and Hypha Flywheel, in that order', () => {
    expect(MEMBER_HOME_SUGGESTED_SPACE_SLUGS).toEqual([
      'hypha-platform',
      'hypha-energy',
      'hypha-flywheel',
    ]);
  });

  it('are all suggested to a person in no space', () => {
    expect(memberHomeSuggestedSpaceSlugs([])).toEqual([
      'hypha-platform',
      'hypha-energy',
      'hypha-flywheel',
    ]);
  });

  it('are not suggested to a member of any space, a suggested one or not', () => {
    // A space that is not one of the three.
    expect(memberHomeSuggestedSpaceSlugs(['vault-test'])).toEqual([]);
    expect(
      memberHomeSuggestedSpaceSlugs(['hypha-collective', 'vault-test']),
    ).toEqual([]);
    // One of the three: the other two are not suggested either.
    expect(memberHomeSuggestedSpaceSlugs(['hypha-energy'])).toEqual([]);
    expect(
      memberHomeSuggestedSpaceSlugs(['hypha-flywheel', 'hypha-platform']),
    ).toEqual([]);
    // A sub-space of one of the three is a space the member joined.
    expect(
      memberHomeSuggestedSpaceSlugs(['hypha-energy-general-assembly']),
    ).toEqual([]);
  });

  it('are none once the member is in all three', () => {
    expect(
      memberHomeSuggestedSpaceSlugs(
        new Set([
          'hypha-flywheel',
          'hypha-energy',
          'space-q',
          'hypha-platform',
        ]),
      ),
    ).toEqual([]);
  });

  it('are all suggested again to a person who left every space', () => {
    expect(memberHomeSuggestedSpaceSlugs(new Set<string>())).toEqual([
      'hypha-platform',
      'hypha-energy',
      'hypha-flywheel',
    ]);
  });

  it('answer a list of their own, not the shared one', () => {
    const first = memberHomeSuggestedSpaceSlugs([]);
    first.pop();
    expect(memberHomeSuggestedSpaceSlugs([])).toHaveLength(3);
  });
});

describe('memberHomeAdventuresCutShort', () => {
  const list = (length: number) =>
    Array.from({ length }, () => ({})) as never[];

  it('names no list of a feed that holds less than it carries', () => {
    expect(
      memberHomeAdventuresCutShort({
        quests: list(3),
        milestones: list(0),
        tasks: list(MEMBER_HOME_ADVENTURE_FEED_LIMIT - 1),
      }),
    ).toEqual([]);
  });

  it('names each list that is as long as the feed carries, in the order of the groups', () => {
    expect(
      memberHomeAdventuresCutShort({
        quests: list(MEMBER_HOME_ADVENTURE_FEED_LIMIT),
        milestones: list(12),
        tasks: list(MEMBER_HOME_ADVENTURE_FEED_LIMIT),
      }),
    ).toEqual(['quests', 'tasks']);
  });
});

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

  it('keeps the rows of any chosen space, given as a set or as a list', () => {
    const more = [
      ...rows,
      {
        id: 4,
        spaceSlug: 'energy',
        spaceTitle: 'Hypha Energy',
        spaceLogo: logo,
      },
    ];
    expect(
      filterMemberHomeBySpaces(more, new Set(['tokenomics', 'energy'])).map(
        (row) => row.id,
      ),
    ).toEqual([1, 3, 4]);
    expect(
      filterMemberHomeBySpaces(more, ['hypha', 'energy']).map((row) => row.id),
    ).toEqual([2, 4]);
    expect(filterMemberHomeBySpaces(more, ['hypha', 'hypha'])).toEqual([
      more[1],
    ]);
    expect(filterMemberHomeBySpaces(more, ['no-such-space'])).toEqual([]);
  });

  it('keeps every row when no space is chosen', () => {
    for (const none of [null, undefined, [], new Set<string>()]) {
      const kept = filterMemberHomeBySpaces(rows, none);
      expect(kept).toEqual(rows);
      expect(kept).not.toBe(rows);
    }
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
  it('keeps "this week" at 7 days and the Home activity window at 90', () => {
    expect(MEMBER_HOME_SIGNAL_DAYS).toBe(7);
    expect(MEMBER_HOME_SIGNAL_ACTIVITY_DAYS).toBe(90);
  });

  it('starts the signals window exactly 90 days before now', () => {
    expect(memberHomeSignalsSince(NOW).toISOString()).toBe(
      '2026-08-17T16:20:00.000Z',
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

  it('merges tasks, milestones and quests into one list, soonest due first, undated last', () => {
    const items = memberHomeAdventureItems({
      tasks: [
        { ...task, id: 11, milestoneDueDate: '2026-11-20' },
        { ...task, id: 12, milestoneDueDate: null },
      ],
      milestones: [
        { ...milestone, id: 21, dueDate: '2026-11-18' },
        { ...milestone, id: 22, dueDate: null },
      ],
      quests: [
        quest({ id: 31, targetDate: '2026-11-25' }),
        quest({
          id: 32,
          targetDate: '2026-12-30',
          milestones: [
            { status: 'done', dueDate: '2026-11-01' },
            { status: 'in_progress', dueDate: '2026-11-16' },
          ],
        }),
        quest({ id: 33 }),
      ],
    });
    expect(items.map((item) => item.key)).toEqual([
      'quest:32',
      'milestone:21',
      'task:11',
      'quest:31',
      'task:12',
      'milestone:22',
      'quest:33',
    ]);
    expect(items.map((item) => item.kind)).toEqual([
      'quest',
      'milestone',
      'task',
      'quest',
      'task',
      'milestone',
      'quest',
    ]);
  });

  it('puts a task before a milestone before a quest due the same day when they do not belong together', () => {
    const sameDay = '2026-11-20';
    const items = memberHomeAdventureItems({
      quests: [quest({ id: 3, targetDate: sameDay })],
      milestones: [
        { ...milestone, id: 2, dueDate: sameDay, questSlug: 'wind-pilot' },
      ],
      tasks: [{ ...task, id: 1, milestoneId: 77, milestoneDueDate: sameDay }],
    });
    expect(items.map((item) => item.key)).toEqual([
      'task:1',
      'milestone:2',
      'quest:3',
    ]);
  });

  describe('parents before what belongs to them on the same date', () => {
    const sameDay = '2026-11-20';
    const keys = (
      adventures: Parameters<typeof memberHomeAdventureItems>[0],
    ): string[] => memberHomeAdventureItems(adventures).map((item) => item.key);
    const solar = (id: number, targetDate: string | null = sameDay) =>
      quest({
        id,
        slug: 'solar-pilot',
        spaceSlug: 'hypha-energy',
        targetDate,
      });

    it('puts a milestone above its own tasks', () => {
      expect(
        keys({
          quests: [],
          milestones: [{ ...milestone, id: 20, dueDate: sameDay }],
          tasks: [
            { ...task, id: 11, milestoneId: 20, milestoneDueDate: sameDay },
            { ...task, id: 12, milestoneId: 20, milestoneDueDate: sameDay },
          ],
        }),
      ).toEqual(['milestone:20', 'task:11', 'task:12']);
    });

    it('puts a quest above its own tasks', () => {
      expect(
        keys({
          quests: [solar(30)],
          milestones: [],
          tasks: [
            { ...task, id: 11, milestoneId: 20, milestoneDueDate: sameDay },
            { ...task, id: 12, milestoneId: 21, milestoneDueDate: sameDay },
          ],
        }),
      ).toEqual(['quest:30', 'task:11', 'task:12']);
    });

    it('puts a quest above its milestone, and the milestone above its tasks', () => {
      expect(
        keys({
          quests: [solar(30)],
          milestones: [{ ...milestone, id: 20, dueDate: sameDay }],
          tasks: [
            { ...task, id: 11, milestoneId: 20, milestoneDueDate: sameDay },
            // Same quest, another milestone that is not in the list.
            { ...task, id: 12, milestoneId: 21, milestoneDueDate: sameDay },
          ],
        }),
      ).toEqual(['quest:30', 'milestone:20', 'task:11', 'task:12']);
    });

    it('falls back to the quest for a task that names no milestone', () => {
      expect(
        keys({
          quests: [solar(30)],
          milestones: [{ ...milestone, id: 20, dueDate: sameDay }],
          tasks: [{ ...task, id: 11, milestoneDueDate: sameDay }],
        }),
      ).toEqual(['quest:30', 'task:11', 'milestone:20']);
    });

    it('leaves the tasks of another milestone or quest where they were', () => {
      expect(
        keys({
          quests: [solar(30), quest({ id: 31, targetDate: sameDay })],
          milestones: [{ ...milestone, id: 20, dueDate: sameDay }],
          tasks: [
            {
              ...task,
              id: 10,
              milestoneId: 99,
              questSlug: 'wind-pilot',
              milestoneDueDate: sameDay,
            },
            { ...task, id: 11, milestoneId: 20, milestoneDueDate: sameDay },
            {
              ...task,
              id: 12,
              milestoneId: 98,
              questSlug: 'wind-pilot',
              milestoneDueDate: sameDay,
            },
          ],
        }),
      ).toEqual([
        'task:10',
        // The quest with its milestone and task stands where its first row,
        // task 11, stood.
        'quest:30',
        'milestone:20',
        'task:11',
        'task:12',
        'quest:31',
      ]);
    });

    it('does not match a quest of the same slug in another space', () => {
      expect(
        keys({
          quests: [quest({ id: 30, slug: 'solar-pilot', targetDate: sameDay })],
          milestones: [],
          tasks: [
            { ...task, id: 11, milestoneId: 20, milestoneDueDate: sameDay },
          ],
        }),
      ).toEqual(['task:11', 'quest:30']);
    });

    it('only reorders rows of one date: an earlier task stays above its later quest', () => {
      expect(
        keys({
          quests: [solar(30, '2026-11-25')],
          milestones: [{ ...milestone, id: 20, dueDate: '2026-11-22' }],
          tasks: [
            {
              ...task,
              id: 11,
              milestoneId: 20,
              milestoneDueDate: '2026-11-18',
            },
          ],
        }),
      ).toEqual(['task:11', 'milestone:20', 'quest:30']);
    });

    it('applies to the rows without a date too', () => {
      expect(
        keys({
          quests: [solar(30, null)],
          milestones: [{ ...milestone, id: 20, dueDate: null }],
          tasks: [{ ...task, id: 11, milestoneId: 20, milestoneDueDate: null }],
        }),
      ).toEqual(['quest:30', 'milestone:20', 'task:11']);
    });

    it('keeps every row exactly once', () => {
      const adventures = {
        quests: [solar(30), solar(31, '2026-11-21'), quest({ id: 32 })],
        milestones: [
          { ...milestone, id: 20, dueDate: sameDay },
          { ...milestone, id: 21, dueDate: '2026-11-21' },
        ],
        tasks: [
          { ...task, id: 11, milestoneId: 20, milestoneDueDate: sameDay },
          { ...task, id: 12, milestoneId: 21, milestoneDueDate: '2026-11-21' },
          { ...task, id: 13, milestoneDueDate: null },
        ],
      };
      expect([...keys(adventures)].sort()).toEqual(
        [
          'milestone:20',
          'milestone:21',
          'quest:30',
          'quest:31',
          'quest:32',
          'task:11',
          'task:12',
          'task:13',
        ].sort(),
      );
    });
  });

  it('keeps the given order of each kind among rows due the same day', () => {
    const items = memberHomeAdventureItems({
      quests: [],
      milestones: [
        { ...milestone, id: 6, dueDate: '2026-11-20' },
        { ...milestone, id: 5, dueDate: '2026-11-20' },
      ],
      tasks: [
        { ...task, id: 9, milestoneDueDate: '2026-11-20' },
        { ...task, id: 7, milestoneDueDate: '2026-11-20' },
        { ...task, id: 8, milestoneDueDate: '2026-11-20' },
      ],
    });
    expect(items.map((item) => item.key)).toEqual([
      'task:9',
      'task:7',
      'task:8',
      'milestone:6',
      'milestone:5',
    ]);
  });

  it('dates a quest by its due or target date only, never by when it was proposed or completed', () => {
    const items = memberHomeAdventureItems({
      tasks: [{ ...task, id: 1, milestoneDueDate: '2026-12-24' }],
      milestones: [],
      quests: [
        // Proposed and completed rows show createdAt / updatedAt, not a due date.
        quest({ id: 2, status: 'proposed', targetDate: '2026-11-01' }),
        quest({ id: 3, status: 'completed', targetDate: '2026-11-02' }),
        quest({ id: 4, targetDate: 'not-a-date' }),
        quest({ id: 5, targetDate: '2026-12-25' }),
      ],
    });
    expect(items.map((item) => item.key)).toEqual([
      'task:1',
      'quest:5',
      'quest:2',
      'quest:3',
      'quest:4',
    ]);
  });

  it('carries each row under its kind, and lists nothing for no adventures', () => {
    const lead = quest({ id: 987_654_323, targetDate: '2026-11-25' });
    expect(
      memberHomeAdventureItems({
        quests: [lead],
        milestones: [milestone],
        tasks: [task],
      }),
    ).toEqual([
      { kind: 'task', key: 'task:987654322', task },
      { kind: 'milestone', key: 'milestone:987654321', milestone },
      { kind: 'quest', key: 'quest:987654323', quest: lead },
    ]);
    expect(
      memberHomeAdventureItems({ quests: [], milestones: [], tasks: [] }),
    ).toEqual([]);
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

describe('Latest signals', () => {
  describe('memberHomeSignalSort', () => {
    it('offers latest activity and newest, latest activity by default', () => {
      expect(MEMBER_HOME_SIGNAL_SORTS).toEqual(['activity', 'newest']);
      expect(MEMBER_HOME_SIGNAL_SORT_DEFAULT).toBe('activity');
    });

    it('reads a stored choice and falls back to the default', () => {
      expect(memberHomeSignalSort('newest')).toBe('newest');
      expect(memberHomeSignalSort('activity')).toBe('activity');
      expect(memberHomeSignalSort('deadline')).toBe('activity');
      expect(memberHomeSignalSort(null)).toBe('activity');
      expect(memberHomeSignalSort(undefined)).toBe('activity');
      expect(memberHomeSignalSort(1)).toBe('activity');
    });
  });

  describe('pages', () => {
    it('reads twenty at a time and never more than fifty', () => {
      expect(MEMBER_HOME_SIGNAL_PAGE_SIZE).toBe(20);
      expect(MEMBER_HOME_SIGNAL_PAGE_MAX).toBe(50);
    });
  });

  describe('memberHomeSignalViewerRelation', () => {
    const VIEWER = 7;
    const OTHER = 9;

    it('says not assigned for a signal the viewer raised: its assignees start as its creator', () => {
      expect(
        memberHomeSignalViewerRelation(
          { creatorId: VIEWER, assigneeIds: [VIEWER] },
          VIEWER,
        ),
      ).toEqual({ assignedToViewer: false });
    });

    it('says assigned for a signal somebody else raised and gave to the viewer', () => {
      expect(
        memberHomeSignalViewerRelation(
          { creatorId: OTHER, assigneeIds: [OTHER, VIEWER] },
          VIEWER,
        ),
      ).toEqual({ assignedToViewer: true });
    });

    it('says neither for a signal of the space the viewer has no part in', () => {
      expect(
        memberHomeSignalViewerRelation(
          { creatorId: OTHER, assigneeIds: [OTHER] },
          VIEWER,
        ),
      ).toEqual({ assignedToViewer: false });
      expect(
        memberHomeSignalViewerRelation(
          { creatorId: OTHER, assigneeIds: [] },
          VIEWER,
        ),
      ).toEqual({ assignedToViewer: false });
    });

    it('stays not assigned when the viewer raised it and others were added', () => {
      expect(
        memberHomeSignalViewerRelation(
          { creatorId: VIEWER, assigneeIds: [VIEWER, OTHER] },
          VIEWER,
        ),
      ).toEqual({ assignedToViewer: false });
      // The viewer took themselves off the assignees: still their signal.
      expect(
        memberHomeSignalViewerRelation(
          { creatorId: VIEWER, assigneeIds: [OTHER] },
          VIEWER,
        ),
      ).toEqual({ assignedToViewer: false });
    });

    it('says assigned on a signal no person raised', () => {
      expect(
        memberHomeSignalViewerRelation(
          { creatorId: null, assigneeIds: [VIEWER] },
          VIEWER,
        ),
      ).toEqual({ assignedToViewer: true });
    });

    it('reads ids stored as text and ignores a list that is not one', () => {
      expect(
        memberHomeSignalViewerRelation(
          { creatorId: OTHER, assigneeIds: ['7'] },
          VIEWER,
        ).assignedToViewer,
      ).toBe(true);
      for (const assigneeIds of [null, undefined, 'x', { 7: true }]) {
        expect(
          memberHomeSignalViewerRelation({ creatorId: OTHER, assigneeIds }, 7),
        ).toEqual({ assignedToViewer: false });
      }
    });
  });

  describe('memberHomeSignalTimeFilter', () => {
    it('reads a time filter and falls back to all', () => {
      expect(MEMBER_HOME_SIGNAL_TIME_FILTERS).toEqual(['all', 'week', 'month']);
      expect(memberHomeSignalTimeFilter('week')).toBe('week');
      expect(memberHomeSignalTimeFilter('month')).toBe('month');
      expect(memberHomeSignalTimeFilter('all')).toBe('all');
      expect(memberHomeSignalTimeFilter('year')).toBe('all');
      expect(memberHomeSignalTimeFilter(null)).toBe('all');
    });

    it('starts a week seven days back and a month thirty', () => {
      expect(memberHomeSignalTimeSince('week', NOW).toISOString()).toBe(
        '2026-11-08T16:20:00.000Z',
      );
      expect(memberHomeSignalTimeSince('month', NOW).toISOString()).toBe(
        '2026-10-16T16:20:00.000Z',
      );
    });
  });

  describe('memberHomeQueryWords', () => {
    it('gives the words of a search, lower-cased, each once', () => {
      expect(memberHomeQueryWords('  Office   HOURS office ')).toEqual([
        'office',
        'hours',
      ]);
    });

    it('gives none for an empty search', () => {
      expect(memberHomeQueryWords('')).toEqual([]);
      expect(memberHomeQueryWords('   ')).toEqual([]);
      expect(memberHomeQueryWords(null)).toEqual([]);
      expect(memberHomeQueryWords(undefined)).toEqual([]);
    });

    it('reads no more than eight words of the first 120 characters', () => {
      expect(memberHomeQueryWords('a b c d e f g h i j')).toEqual([
        'a',
        'b',
        'c',
        'd',
        'e',
        'f',
        'g',
        'h',
      ]);
      expect(memberHomeQueryWords(`${'x'.repeat(200)} tail`)).toEqual([
        'x'.repeat(120),
      ]);
    });
  });

  describe('memberHomeSignalCounts', () => {
    const group = (
      spaceSlug: string,
      type: string | null,
      all: number,
      month: number,
      week: number,
    ): MemberHomeSignalGroup => ({ spaceSlug, type, all, month, week });
    // 258 signals in the window: more than any one page holds.
    const groups = [
      group('hypha', 'Opportunity', 120, 40, 10),
      group('hypha', 'Need', 60, 20, 5),
      group('energy', 'Opportunity', 70, 30, 12),
      group('energy', 'Risk', 8, 0, 0),
    ];

    it('counts every matching signal, however many a page holds', () => {
      const { total, facets } = memberHomeSignalCounts(groups, {});
      expect(total).toBe(258);
      expect(facets.time).toEqual({ all: 258, month: 90, week: 27 });
      expect(facets.spaces).toEqual([
        { slug: 'energy', count: 78 },
        { slug: 'hypha', count: 180 },
      ]);
      expect(facets.types).toEqual([
        { type: 'Opportunity', count: 190 },
        { type: 'Need', count: 60 },
        { type: 'Risk', count: 8 },
      ]);
    });

    it('narrows the total by space, time and type together', () => {
      expect(
        memberHomeSignalCounts(groups, {
          spaces: ['hypha'],
          time: 'month',
          type: 'Opportunity',
        }).total,
      ).toBe(40);
      expect(memberHomeSignalCounts(groups, { time: 'week' }).total).toBe(27);
      expect(
        memberHomeSignalCounts(groups, { spaces: ['hypha', 'energy'] }).total,
      ).toBe(258);
    });

    it('counts each filter by what the other filters leave', () => {
      const { facets } = memberHomeSignalCounts(groups, {
        spaces: ['energy'],
        time: 'month',
        type: 'Opportunity',
      });
      // Spaces: not narrowed by the chosen space, the time or the type.
      expect(facets.spaces).toEqual([
        { slug: 'energy', count: 78 },
        { slug: 'hypha', count: 180 },
      ]);
      // Time: in the chosen space, of the chosen type.
      expect(facets.time).toEqual({ all: 70, month: 30, week: 12 });
      // Types: in the chosen space and time, whatever type is chosen. Risk
      // has nothing this month, so it is not offered.
      expect(facets.types).toEqual([{ type: 'Opportunity', count: 30 }]);
    });

    it('reads a type as stored with spaces around it, and skips a blank one', () => {
      const { total, facets } = memberHomeSignalCounts(
        [
          group('hypha', ' Need ', 2, 2, 2),
          group('hypha', 'Need', 3, 3, 3),
          group('hypha', '  ', 4, 4, 4),
          group('hypha', null, 1, 1, 1),
        ],
        { type: 'Need' },
      );
      expect(total).toBe(5);
      expect(facets.types).toEqual([{ type: 'Need', count: 5 }]);
      expect(facets.spaces).toEqual([{ slug: 'hypha', count: 10 }]);
    });

    it('orders types by how many signals, then by name', () => {
      expect(
        memberHomeSignalCounts(
          [
            group('hypha', 'Risk', 2, 0, 0),
            group('hypha', 'Need', 2, 0, 0),
            group('hypha', 'Opportunity', 5, 0, 0),
          ],
          {},
        ).facets.types.map((option) => option.type),
      ).toEqual(['Opportunity', 'Need', 'Risk']);
    });

    it('counts nothing for no groups, and for a space that is not in them', () => {
      expect(memberHomeSignalCounts([], {})).toEqual({
        total: 0,
        facets: {
          spaces: [],
          time: { all: 0, week: 0, month: 0 },
          types: [],
        },
      });
      expect(
        memberHomeSignalCounts(groups, { spaces: ['elsewhere'] }).total,
      ).toBe(0);
    });

    it('ignores a count that is not a number', () => {
      expect(
        memberHomeSignalCounts([group('hypha', 'Need', Number.NaN, -1, 3)], {
          time: 'week',
        }),
      ).toMatchObject({ total: 3, facets: { spaces: [] } });
    });
  });

  describe('memberHomeSpaceFilterOptionsFromCounts', () => {
    const space = (slug: string, title: string) => ({ slug, title, logo });

    it('lists every member space with its count, the ones with signals first', () => {
      expect(
        memberHomeSpaceFilterOptionsFromCounts(
          [
            space('zeta', 'Zeta'),
            space('alpha', 'Alpha'),
            space('beta', 'Beta'),
            space('alpha', 'Alpha again'),
          ],
          [
            { slug: 'zeta', count: 140 },
            { slug: 'beta', count: 3 },
            { slug: 'not-mine', count: 9 },
          ],
        ),
      ).toEqual([
        { slug: 'beta', title: 'Beta', logo, count: 3 },
        { slug: 'zeta', title: 'Zeta', logo, count: 140 },
        { slug: 'alpha', title: 'Alpha', logo, count: 0 },
      ]);
    });
  });
});

describe('memberHomeLoadMore', () => {
  it('shows the rows asked for and adds a full step while enough remain', () => {
    expect(memberHomeLoadMore(10, 3, 5)).toEqual({ visible: 3, next: 5 });
    expect(memberHomeLoadMore(10, 5, 5)).toEqual({ visible: 5, next: 5 });
  });

  it('adds only what is left on the last step, and nothing once all show', () => {
    expect(memberHomeLoadMore(10, 8, 5)).toEqual({ visible: 8, next: 2 });
    expect(memberHomeLoadMore(10, 10, 5)).toEqual({ visible: 10, next: 0 });
  });

  it('never shows more rows than there are', () => {
    expect(memberHomeLoadMore(4, 6, 5)).toEqual({ visible: 4, next: 0 });
    expect(memberHomeLoadMore(0, 3, 5)).toEqual({ visible: 0, next: 0 });
  });

  it('never goes below zero', () => {
    expect(memberHomeLoadMore(10, -2, 5)).toEqual({ visible: 0, next: 5 });
    expect(memberHomeLoadMore(10, 3, -5)).toEqual({ visible: 3, next: 0 });
    expect(memberHomeLoadMore(10, 3, 0)).toEqual({ visible: 3, next: 0 });
  });
});

const PUBLIC: MemberHomeSpaceVisibility = { discoverability: 0, access: 0 };

describe('isMemberHomePublicSpace', () => {
  const listed = { web3SpaceId: 901 };

  it('is true for a listed on-chain space that anyone may find and read', () => {
    expect(isMemberHomePublicSpace(listed, PUBLIC)).toBe(true);
    expect(
      isMemberHomePublicSpace(
        { web3SpaceId: 901, isArchived: false, flags: [] },
        PUBLIC,
      ),
    ).toBe(true);
    expect(
      isMemberHomePublicSpace(
        { web3SpaceId: 901, isArchived: null, flags: null },
        PUBLIC,
      ),
    ).toBe(true);
    expect(
      isMemberHomePublicSpace({ web3SpaceId: Number.MAX_SAFE_INTEGER }, PUBLIC),
    ).toBe(true);
  });

  it('fails closed when the on-chain levels could not be read', () => {
    expect(isMemberHomePublicSpace(listed, null)).toBe(false);
    expect(isMemberHomePublicSpace(listed, undefined)).toBe(false);
  });

  it.each([
    ['discoverability is network-only', { discoverability: 1, access: 0 }],
    ['discoverability is organisation-only', { discoverability: 2, access: 0 }],
    ['discoverability is members-only', { discoverability: 3, access: 0 }],
    ['access is network-only', { discoverability: 0, access: 1 }],
    ['access is organisation-only', { discoverability: 0, access: 2 }],
    ['access is members-only', { discoverability: 0, access: 3 }],
    ['both are restricted', { discoverability: 1, access: 1 }],
    ['a level is negative', { discoverability: -1, access: 0 }],
    ['a level is not a number', { discoverability: Number.NaN, access: 0 }],
  ])('is false when %s', (_label, visibility) => {
    expect(isMemberHomePublicSpace(listed, visibility)).toBe(false);
  });

  it('is false when a level is missing or not the number 0', () => {
    const malformed = [
      {},
      { discoverability: 0 },
      { access: 0 },
      { discoverability: '0', access: '0' },
      { discoverability: null, access: null },
      { discoverability: 0n, access: 0n },
      { discoverability: false, access: false },
    ];
    for (const visibility of malformed) {
      expect(
        isMemberHomePublicSpace(
          listed,
          visibility as unknown as MemberHomeSpaceVisibility,
        ),
      ).toBe(false);
    }
  });

  it('is false for an archived space, even with public levels', () => {
    expect(
      isMemberHomePublicSpace({ web3SpaceId: 901, isArchived: true }, PUBLIC),
    ).toBe(false);
  });

  it.each(['sandbox', 'demo', 'archived'])(
    'is false for a space flagged %s, even with public levels',
    (flag) => {
      expect(
        isMemberHomePublicSpace({ web3SpaceId: 901, flags: [flag] }, PUBLIC),
      ).toBe(false);
    },
  );

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['zero', 0],
    ['negative', -901],
    ['a fraction', 901.5],
    ['NaN', Number.NaN],
    ['infinite', Number.POSITIVE_INFINITY],
    ['beyond the safe integers', Number.MAX_SAFE_INTEGER + 1],
    ['a numeric string', '901' as unknown as number],
    ['a bigint', 901n as unknown as number],
  ])('is false when the on-chain id is %s', (_label, web3SpaceId) => {
    expect(isMemberHomePublicSpace({ web3SpaceId }, PUBLIC)).toBe(false);
  });
});

describe('selectMemberHomePlatformItems', () => {
  type PlatformCall = Extract<MemberHomePlatformItem, { kind: 'call' }>;
  type PlatformSignal = Extract<MemberHomePlatformItem, { kind: 'signal' }>;

  const OPEN_SPACE = { id: 510, web3SpaceId: 910 };
  const OTHER_OPEN_SPACE = { id: 511, web3SpaceId: 911 };
  const visibility = new Map<number, MemberHomeSpaceVisibility>([
    [910, PUBLIC],
    [911, PUBLIC],
  ]);

  function platformCall(
    id: string,
    overrides: Partial<PlatformCall> = {},
  ): PlatformCall {
    return {
      kind: 'call',
      id: `call:${id}`,
      title: 'Open call',
      description: null,
      type: 'call',
      startsAt: '2026-11-15T18:00:00.000Z',
      endsAt: '2026-11-15T19:00:00.000Z',
      allDay: false,
      spaceSlug: 'open-space',
      spaceTitle: 'Open Space',
      spaceLogo: logo,
      ...overrides,
    };
  }

  function platformSignal(
    id: string,
    overrides: Partial<PlatformSignal> = {},
  ): PlatformSignal {
    return {
      kind: 'signal',
      id: `signal:${id}`,
      slug: `signal-${id}`,
      title: 'Open signal',
      description: '',
      type: 'idea',
      messages: 0,
      createdAt: '2026-11-14T10:00:00.000Z',
      spaceSlug: 'open-space',
      spaceTitle: 'Open Space',
      spaceLogo: logo,
      ...overrides,
    };
  }

  function candidate(
    item: MemberHomePlatformItem,
    space: MemberHomePlatformCandidate['space'] = OPEN_SPACE,
  ): MemberHomePlatformCandidate {
    return { item, space };
  }

  /** A call and a signal that must never reach the list. */
  function secrets(
    space: MemberHomePlatformCandidate['space'],
  ): MemberHomePlatformCandidate[] {
    const hiddenSpace = {
      spaceSlug: 'secret-sentinel-space',
      spaceTitle: 'Secret Sentinel Space',
    };
    return [
      candidate(
        platformCall(`secret-${space.id}`, {
          title: 'secret-sentinel call',
          ...hiddenSpace,
        }),
        space,
      ),
      candidate(
        platformSignal(`secret-${space.id}`, {
          title: 'secret-sentinel signal',
          ...hiddenSpace,
        }),
        space,
      ),
    ];
  }

  const select = (
    candidates: readonly MemberHomePlatformCandidate[],
    options: Partial<Parameters<typeof selectMemberHomePlatformItems>[1]> = {},
  ) =>
    selectMemberHomePlatformItems(candidates, {
      visibility,
      memberSpaceIds: [],
      now: NOW,
      limit: 20,
      ...options,
    });
  const ids = (items: readonly MemberHomePlatformItem[]) =>
    items.map((item) => item.id);

  it('keeps calls and signals from public spaces the viewer is not in', () => {
    const openCall = platformCall('open');
    const openSignal = platformSignal('open');
    expect(
      select([
        candidate(openCall, OPEN_SPACE),
        candidate(openSignal, OTHER_OPEN_SPACE),
      ]),
    ).toEqual([openCall, openSignal]);
  });

  it('drops everything from the viewer’s own spaces, given as a list or a set', () => {
    const candidates = [
      ...secrets(OPEN_SPACE),
      candidate(platformSignal('elsewhere'), OTHER_OPEN_SPACE),
    ];
    for (const memberSpaceIds of [[510], new Set([510])]) {
      const items = select(candidates, { memberSpaceIds });
      expect(ids(items)).toEqual(['signal:elsewhere']);
      expect(JSON.stringify(items).toLowerCase()).not.toContain(
        'secret-sentinel',
      );
    }
    expect(select(candidates, { memberSpaceIds: [510, 511] })).toEqual([]);
  });

  it.each([
    ['is missing', undefined],
    ['has restricted discoverability', { discoverability: 1, access: 0 }],
    ['has restricted access', { discoverability: 0, access: 1 }],
    ['is members-only', { discoverability: 3, access: 3 }],
  ])(
    'drops everything from a space whose on-chain visibility %s',
    (_label, levels) => {
      const space = { id: 987_654_321, web3SpaceId: 987_654 };
      const read = new Map(visibility);
      if (levels) read.set(space.web3SpaceId, levels);
      const items = select(
        [...secrets(space), candidate(platformSignal('open'))],
        { visibility: read },
      );
      expect(ids(items)).toEqual(['signal:open']);
      expect(
        items.some((item) => item.spaceSlug === 'secret-sentinel-space'),
      ).toBe(false);
      expect(JSON.stringify(items).toLowerCase()).not.toContain(
        'secret-sentinel',
      );
    },
  );

  it('shows nothing when no visibility could be read at all', () => {
    expect(
      select(
        [candidate(platformCall('open')), candidate(platformSignal('open'))],
        { visibility: new Map() },
      ),
    ).toEqual([]);
  });

  it.each([
    ['an archived space', { isArchived: true }],
    ['a sandbox space', { flags: ['sandbox'] }],
    ['a demo space', { flags: ['demo'] }],
    ['a space flagged archived', { flags: ['archived'] }],
  ])('drops everything from %s, even with public levels', (_label, state) => {
    const space = { ...OPEN_SPACE, ...state };
    const items = select([
      ...secrets(space),
      candidate(platformSignal('open'), OTHER_OPEN_SPACE),
    ]);
    expect(ids(items)).toEqual(['signal:open']);
    expect(JSON.stringify(items).toLowerCase()).not.toContain(
      'secret-sentinel',
    );
  });

  it('drops everything from a space with no usable on-chain id', () => {
    // Levels filed under 0 must not make an off-chain space public.
    const read = new Map(visibility).set(0, PUBLIC);
    for (const web3SpaceId of [null, 0]) {
      const items = select(
        [
          ...secrets({ id: 987_654_321, web3SpaceId }),
          candidate(platformSignal('open')),
        ],
        { visibility: read },
      );
      expect(ids(items)).toEqual(['signal:open']);
      expect(JSON.stringify(items).toLowerCase()).not.toContain(
        'secret-sentinel',
      );
    }
  });

  it('drops calls that have ended and keeps the live and upcoming ones', () => {
    const items = select([
      candidate(
        platformCall('ended', {
          startsAt: '2026-11-15T14:00:00.000Z',
          endsAt: '2026-11-15T15:00:00.000Z',
        }),
      ),
      candidate(
        platformCall('ending-now', {
          startsAt: '2026-11-15T15:20:00.000Z',
          endsAt: '2026-11-15T16:20:00.000Z',
        }),
      ),
      candidate(
        platformCall('live', {
          startsAt: '2026-11-15T16:00:00.000Z',
          endsAt: '2026-11-15T17:00:00.000Z',
        }),
      ),
      candidate(platformCall('upcoming')),
    ]);
    expect(ids(items)).toEqual(['call:live', 'call:upcoming']);
  });

  it('lists an item once when it is offered twice', () => {
    const items = select([
      candidate(platformSignal('twice')),
      candidate(platformCall('twice')),
      candidate(platformSignal('twice', { title: 'Again' }), OTHER_OPEN_SPACE),
      candidate(platformCall('twice', { title: 'Again' })),
    ]);
    expect(ids(items)).toEqual(['call:twice', 'signal:twice']);
    expect(items.map((item) => item.title)).toEqual([
      'Open call',
      'Open signal',
    ]);
  });

  const mixed = [
    candidate(
      platformSignal('older', { createdAt: '2026-11-13T10:00:00.000Z' }),
    ),
    candidate(
      platformCall('later', {
        startsAt: '2026-11-15T19:00:00.000Z',
        endsAt: '2026-11-15T20:00:00.000Z',
      }),
    ),
    candidate(
      platformCall('live', {
        startsAt: '2026-11-15T16:00:00.000Z',
        endsAt: '2026-11-15T17:00:00.000Z',
      }),
      OTHER_OPEN_SPACE,
    ),
    candidate(
      platformSignal('newer', { createdAt: '2026-11-15T10:00:00.000Z' }),
      OTHER_OPEN_SPACE,
    ),
    candidate(
      platformCall('soon', {
        startsAt: '2026-11-15T17:30:00.000Z',
        endsAt: '2026-11-15T18:30:00.000Z',
      }),
    ),
  ];

  it('takes a call and a signal in turn: calls live then soonest, signals newest first', () => {
    expect(ids(select(mixed))).toEqual([
      'call:live',
      'signal:newer',
      'call:soon',
      'signal:older',
      'call:later',
    ]);
  });

  it('lists the rest of the longer kind once the other runs out', () => {
    expect(
      ids(
        select([
          candidate(platformCall('only')),
          candidate(
            platformSignal('old', { createdAt: '2026-11-01T10:00:00.000Z' }),
          ),
          candidate(
            platformSignal('new', { createdAt: '2026-11-15T10:00:00.000Z' }),
          ),
          candidate(
            platformSignal('mid', { createdAt: '2026-11-10T10:00:00.000Z' }),
          ),
        ]),
      ),
    ).toEqual(['call:only', 'signal:new', 'signal:mid', 'signal:old']);
  });

  it('orders signals raised at the same time by id', () => {
    expect(
      ids(
        select([
          candidate(platformSignal('b')),
          candidate(platformSignal('c')),
          candidate(platformSignal('a')),
        ]),
      ),
    ).toEqual(['signal:a', 'signal:b', 'signal:c']);
  });

  it('stops at the limit', () => {
    expect(ids(select(mixed, { limit: 4 }))).toEqual([
      'call:live',
      'signal:newer',
      'call:soon',
      'signal:older',
    ]);
    expect(ids(select(mixed, { limit: 3 }))).toEqual([
      'call:live',
      'signal:newer',
      'call:soon',
    ]);
    expect(ids(select(mixed, { limit: 1 }))).toEqual(['call:live']);
  });

  it('lists nothing for a limit of zero or less, and for no candidates', () => {
    expect(select(mixed, { limit: 0 })).toEqual([]);
    expect(select(mixed, { limit: -1 })).toEqual([]);
    expect(select([])).toEqual([]);
  });
});

describe('memberHomeWaitingItems', () => {
  const proposals = [
    proposal({ id: 3, endsAt: null }),
    proposal({ id: 1, endsAt: '2026-11-20T00:00:00.000Z' }),
    proposal({ id: 2, endsAt: '2026-11-16T00:00:00.000Z' }),
  ];
  const at = (iso: string) => Date.parse(iso);
  const mentions = [
    mention({ id: '$mid', timestamp: at('2026-11-14T09:00:00.000Z') }),
    mention({ id: '$old', timestamp: at('2026-11-10T09:00:00.000Z') }),
    mention({ id: '$new', timestamp: at('2026-11-15T15:00:00.000Z') }),
  ];
  const keys = (items: ReadonlyArray<{ key: string }>) =>
    items.map((item) => item.key);

  it('lists proposals soonest to close first, an unread close time last', () => {
    const items = memberHomeWaitingItems(proposals, mentions, 'proposals');
    expect(keys(items)).toEqual(['proposal:2', 'proposal:1', 'proposal:3']);
    expect(items[0]).toEqual({
      kind: 'proposal',
      key: 'proposal:2',
      proposal: proposals[2],
    });
  });

  it('lists mentions newest first', () => {
    const items = memberHomeWaitingItems(proposals, mentions, 'mentions');
    expect(keys(items)).toEqual([
      'mention:$new',
      'mention:$mid',
      'mention:$old',
    ]);
    expect(items[0]).toEqual({
      kind: 'mention',
      key: 'mention:$new',
      mention: mentions[2],
    });
  });

  it('takes a proposal and a mention in turn under All, the default', () => {
    const expected = [
      'proposal:2',
      'mention:$new',
      'proposal:1',
      'mention:$mid',
      'proposal:3',
      'mention:$old',
    ];
    expect(keys(memberHomeWaitingItems(proposals, mentions, 'all'))).toEqual(
      expected,
    );
    expect(keys(memberHomeWaitingItems(proposals, mentions))).toEqual(expected);
  });

  it('lists the rest of the longer kind once the other runs out', () => {
    expect(keys(memberHomeWaitingItems(proposals, [mentions[0]!]))).toEqual([
      'proposal:2',
      'mention:$mid',
      'proposal:1',
      'proposal:3',
    ]);
    expect(keys(memberHomeWaitingItems([proposals[1]!], mentions))).toEqual([
      'proposal:1',
      'mention:$new',
      'mention:$mid',
      'mention:$old',
    ]);
    expect(keys(memberHomeWaitingItems([], mentions))).toEqual([
      'mention:$new',
      'mention:$mid',
      'mention:$old',
    ]);
    expect(keys(memberHomeWaitingItems(proposals, []))).toEqual([
      'proposal:2',
      'proposal:1',
      'proposal:3',
    ]);
  });

  it('lists nothing when nothing is waiting', () => {
    expect(memberHomeWaitingItems([], [])).toEqual([]);
    expect(memberHomeWaitingItems([], mentions, 'proposals')).toEqual([]);
    expect(memberHomeWaitingItems(proposals, [], 'mentions')).toEqual([]);
  });

  it('breaks ties by id: proposals closing together, mentions sent together', () => {
    const closing = '2026-11-18T00:00:00.000Z';
    const sent = at('2026-11-15T12:00:00.000Z');
    expect(
      keys(
        memberHomeWaitingItems(
          [
            proposal({ id: 8, endsAt: closing }),
            proposal({ id: 7, endsAt: closing }),
          ],
          [
            mention({ id: '$b', timestamp: sent }),
            mention({ id: '$a', timestamp: sent }),
          ],
        ),
      ),
    ).toEqual(['proposal:7', 'mention:$a', 'proposal:8', 'mention:$b']);
  });

  it('does not reorder the lists it was given', () => {
    memberHomeWaitingItems(proposals, mentions);
    expect(proposals.map((item) => item.id)).toEqual([3, 1, 2]);
    expect(mentions.map((item) => item.id)).toEqual(['$mid', '$old', '$new']);
  });
});

describe('memberHomePublicSpaceIds', () => {
  const PUBLIC_LEVELS = { discoverability: 0, access: 0 };
  const space = (
    id: number,
    extra?: Partial<{
      web3SpaceId: number | null;
      isArchived: boolean;
      flags: string[];
    }>,
  ) => ({ id, web3SpaceId: id + 100, isArchived: false, flags: [], ...extra });

  it('keeps only the spaces the chain says are public', () => {
    const visibility = new Map([
      [101, PUBLIC_LEVELS],
      [102, { discoverability: 0, access: 1 }],
      [103, { discoverability: 2, access: 0 }],
      [104, PUBLIC_LEVELS],
    ]);
    expect(
      memberHomePublicSpaceIds([space(1), space(2), space(3), space(4)], {
        visibility,
        memberSpaceIds: [],
      }),
    ).toEqual([1, 4]);
  });

  it('fails closed: no levels, no on-chain id, archived, sandbox or demo is not public', () => {
    const visibility = new Map([
      [103, PUBLIC_LEVELS],
      [104, PUBLIC_LEVELS],
      [105, PUBLIC_LEVELS],
    ]);
    expect(
      memberHomePublicSpaceIds(
        [
          space(1),
          space(2, { web3SpaceId: null }),
          space(3, { isArchived: true }),
          space(4, { flags: ['sandbox'] }),
          space(5, { flags: ['demo'] }),
        ],
        { visibility, memberSpaceIds: [] },
      ),
    ).toEqual([]);
  });

  it("leaves out the viewer's own spaces, and lists a space once", () => {
    const visibility = new Map([
      [101, PUBLIC_LEVELS],
      [102, PUBLIC_LEVELS],
    ]);
    expect(
      memberHomePublicSpaceIds([space(1), space(2), space(2), space(1)], {
        visibility,
        memberSpaceIds: new Set([1]),
      }),
    ).toEqual([2]);
  });

  it('answers an empty list for no spaces', () => {
    expect(
      memberHomePublicSpaceIds([], {
        visibility: new Map(),
        memberSpaceIds: [],
      }),
    ).toEqual([]);
  });
});
