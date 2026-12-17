import { describe, expect, it } from 'vitest';

import {
  aliasLocalpart,
  channelDisplayName,
  channelHasRecentActivity,
  channelIsRelevantToMember,
  channelRowsFromSnapshots,
  inboxCoherenceSlug,
  inboxContextHref,
  inboxContextLine,
  inboxFilterCounts,
  inboxFilterIsListed,
  isInboxDirectConversation,
  inboxListWindow,
  INBOX_LIST_PAGE,
  inboxKindForRoomType,
  isInboxChannelKind,
  resolveInboxPlace,
  rowMatchesInboxFilter,
  memberConversationInSpace,
  messagesScopeCounts,
  mobileInboxTabCounts,
  rowMatchesMobileInboxTab,
  type InboxContext,
  type InboxPlace,
} from '../messages-inbox';

const context: InboxContext = {
  spaces: [
    {
      id: 2,
      slug: 'hypha-platform',
      title: 'Hypha Platform',
      parentId: 1,
      chatRoomId: '!space:hs',
      logoUrl: null,
      rootSlug: 'hypha',
      rootTitle: 'Hypha',
    },
  ],
  signals: [
    {
      roomId: '!signal:hs',
      title: 'Roadmap page',
      type: 'Need',
      slug: 'roadmap-page',
      spaceSlug: 'hypha-platform',
      spaceTitle: 'Hypha Platform',
      rootSlug: 'hypha',
      rootTitle: 'Hypha',
      notified: true,
    },
  ],
};

const now = new Date('2026-10-27T12:00:00Z').getTime();
const recent = new Date('2026-09-01T12:00:00Z').getTime();
const quiet = new Date('2026-06-01T12:00:00Z').getTime();

describe('messages inbox filters', () => {
  it('keeps direct chats out of space, ecosystem, and network filters', () => {
    expect(rowMatchesInboxFilter('dm', 'direct')).toBe(true);
    expect(rowMatchesInboxFilter('group', 'direct')).toBe(true);
    expect(rowMatchesInboxFilter('dm', 'spaces')).toBe(false);
    expect(rowMatchesInboxFilter('group', 'network')).toBe(false);
    expect(rowMatchesInboxFilter('space', 'rooms')).toBe(true);
    expect(rowMatchesInboxFilter('space-public', 'rooms')).toBe(true);
    expect(rowMatchesInboxFilter('signal', 'rooms')).toBe(false);
    expect(rowMatchesInboxFilter('signal', 'signals')).toBe(true);
    expect(rowMatchesInboxFilter('signal', 'spaces')).toBe(true);
    expect(rowMatchesInboxFilter('proposal', 'proposals')).toBe(true);
    expect(rowMatchesInboxFilter('proposal', 'rooms')).toBe(false);
    expect(rowMatchesInboxFilter('proposal', 'signals')).toBe(false);
    expect(rowMatchesInboxFilter('proposal', 'spaces')).toBe(true);
    expect(rowMatchesInboxFilter('ecosystem', 'ecosystem')).toBe(true);
    expect(rowMatchesInboxFilter('network', 'network')).toBe(true);
    expect(rowMatchesInboxFilter('space', 'all')).toBe(true);
  });

  it('splits the phone list into All, Direct, Groups, and Channels', () => {
    expect(rowMatchesMobileInboxTab('dm', 'direct')).toBe(true);
    expect(rowMatchesMobileInboxTab('group', 'direct')).toBe(false);
    expect(rowMatchesMobileInboxTab('group', 'groups')).toBe(true);
    expect(rowMatchesMobileInboxTab('dm', 'groups')).toBe(false);
    for (const kind of [
      'space',
      'space-public',
      'signal',
      'proposal',
      'quest',
      'context',
      'pipeline',
      'ecosystem',
      'network',
    ] as const) {
      expect(rowMatchesMobileInboxTab(kind, 'channels')).toBe(true);
      expect(rowMatchesMobileInboxTab(kind, 'all')).toBe(true);
    }
    for (const kind of ['dm', 'group'] as const) {
      expect(rowMatchesMobileInboxTab(kind, 'channels')).toBe(false);
      expect(rowMatchesMobileInboxTab(kind, 'all')).toBe(true);
    }
  });

  it('counts every space thread on the phone Channels tab', () => {
    expect(
      mobileInboxTabCounts([
        { kind: 'dm' },
        { kind: 'dm' },
        { kind: 'group' },
        { kind: 'space' },
        { kind: 'space-public' },
        { kind: 'signal' },
        { kind: 'proposal' },
        { kind: 'quest' },
        { kind: 'context' },
        { kind: 'pipeline' },
        { kind: 'ecosystem' },
        { kind: 'network' },
      ]),
    ).toEqual({ all: 12, direct: 2, groups: 1, channels: 9 });
  });

  it('counts Everywhere vs this-space for the scope control', () => {
    expect(
      messagesScopeCounts(
        [
          { kind: 'dm', spaceSlug: null },
          { kind: 'group', spaceSlug: 'hypha' },
          { kind: 'space', spaceSlug: 'hypha' },
          { kind: 'space', spaceSlug: 'other' },
          { kind: 'network', spaceSlug: null },
        ],
        'hypha',
      ),
    ).toEqual({ all: 5, space: 3 });
  });

  it('treats proposal rooms as their own messages channel', () => {
    expect(inboxKindForRoomType('io.hypha.room.proposal')).toBe('proposal');
    expect(
      isInboxChannelKind(inboxKindForRoomType('io.hypha.room.proposal')),
    ).toBe(true);
    expect(
      isInboxChannelKind(inboxKindForRoomType('io.hypha.room.space')),
    ).toBe(true);
    expect(isInboxChannelKind('dm')).toBe(false);
  });

  it('lists quest channels under Spaces and their own Quests filter', () => {
    expect(inboxKindForRoomType('io.hypha.room.quest')).toBe('quest');
    expect(rowMatchesInboxFilter('quest', 'quests')).toBe(true);
    expect(rowMatchesInboxFilter('quest', 'spaces')).toBe(true);
    expect(rowMatchesInboxFilter('quest', 'signals')).toBe(false);
    expect(rowMatchesInboxFilter('signal', 'quests')).toBe(false);

    const rows = channelRowsFromSnapshots(
      [
        {
          roomId: '!quest:hs',
          roomType: 'io.hypha.room.quest',
          name: 'Quest room',
          aliases: [],
          preview: 'Quest accepted — channel opened',
          mine: false,
          lastTs: recent,
          unread: 1,
        },
        {
          roomId: '!other-quest:hs',
          roomType: 'io.hypha.room.quest',
          name: 'Another space quest',
          aliases: [],
          preview: 'hello',
          mine: false,
          lastTs: recent,
          unread: 0,
        },
      ],
      {
        ...context,
        quests: [
          {
            roomId: '!quest:hs',
            title: 'Onboarding matcher',
            slug: 'onboarding-matcher',
            spaceSlug: 'hypha-platform',
            spaceTitle: 'Hypha Platform',
            rootSlug: 'hypha',
            rootTitle: 'Hypha',
          },
        ],
      },
      'Network',
      now,
    );
    expect(rows.map((row) => [row.roomId, row.name, row.inbox.kind])).toEqual([
      ['!quest:hs', 'Onboarding matcher', 'quest'],
    ]);
  });

  it('lists quest channels the member has not joined, including quiet ones', () => {
    const quests = [
      {
        roomId: '!unjoined:hs',
        title: 'Garden map',
        slug: 'garden-map',
        spaceSlug: 'hypha-platform',
        spaceTitle: 'Hypha Platform',
        rootSlug: 'hypha',
        rootTitle: 'Hypha',
      },
      {
        roomId: 'provisioning:123:abc',
        title: 'Still opening',
        slug: 'still-opening',
        spaceSlug: 'hypha-platform',
        spaceTitle: 'Hypha Platform',
        rootSlug: 'hypha',
        rootTitle: 'Hypha',
      },
    ];
    const rows = channelRowsFromSnapshots(
      [
        {
          roomId: '!quiet-quest:hs',
          roomType: 'io.hypha.room.quest',
          name: 'Old quest room',
          aliases: [],
          preview: 'accepted in the spring',
          mine: false,
          lastTs: quiet,
          unread: 0,
        },
      ],
      {
        ...context,
        quests: [
          ...quests,
          {
            roomId: '!quiet-quest:hs',
            title: 'Spring matcher',
            slug: 'spring-matcher',
            spaceSlug: 'hypha-platform',
            spaceTitle: 'Hypha Platform',
            rootSlug: 'hypha',
            rootTitle: 'Hypha',
          },
        ],
      },
      'Network',
      now,
    );
    expect(rows.map((row) => [row.roomId, row.name, row.preview])).toEqual([
      ['!quiet-quest:hs', 'Spring matcher', 'accepted in the spring'],
      ['!unjoined:hs', 'Garden map', ''],
    ]);
    expect(rows.every((row) => row.inbox.kind === 'quest')).toBe(true);
  });

  it('counts each conversation once per matching filter', () => {
    const counts = inboxFilterCounts([
      { kind: 'dm', unread: 2 },
      { kind: 'signal', unread: 1 },
      { kind: 'network', unread: 0 },
    ]);
    expect(counts.all).toEqual({ total: 3, unread: 3 });
    expect(counts.direct).toEqual({ total: 1, unread: 2 });
    expect(counts.signals).toEqual({ total: 1, unread: 1 });
    expect(counts.spaces).toEqual({ total: 1, unread: 1 });
    expect(counts.network).toEqual({ total: 1, unread: 0 });
  });

  it('lists a pipeline conversation only after it has a message', () => {
    expect(inboxKindForRoomType('io.hypha.room.pipeline')).toBe('pipeline');
    expect(rowMatchesInboxFilter('pipeline', 'pipeline')).toBe(true);
    expect(rowMatchesInboxFilter('pipeline', 'spaces')).toBe(true);
    expect(rowMatchesInboxFilter('pipeline', 'signals')).toBe(false);
    expect(inboxFilterIsListed('pipeline', { total: 0 })).toBe(false);
    expect(inboxFilterIsListed('signals', { total: 0 })).toBe(true);
    expect(inboxFilterIsListed('pipeline', { total: 1 })).toBe(true);

    const pipelineContext = {
      ...context,
      pipelines: [
        {
          roomId: '!deal:hs',
          title: 'Acme',
          dealId: 42,
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
          rootSlug: 'hypha',
          rootTitle: 'Hypha',
        },
      ],
    };
    const quiet = channelRowsFromSnapshots(
      [
        {
          roomId: '!deal:hs',
          roomType: 'io.hypha.room.pipeline',
          name: 'Acme',
          aliases: [],
          preview: '',
          mine: false,
          lastTs: null,
          unread: 0,
        },
      ],
      pipelineContext,
      'Network',
      now,
    );
    expect(quiet).toEqual([]);
    const spoken = channelRowsFromSnapshots(
      [
        {
          roomId: '!deal:hs',
          roomType: 'io.hypha.room.pipeline',
          name: 'Acme room',
          aliases: [],
          preview: 'Can we move this forward?',
          mine: false,
          lastTs: recent,
          unread: 1,
        },
      ],
      pipelineContext,
      'Network',
      now,
    );
    expect(spoken).toHaveLength(1);
    expect(spoken[0]?.name).toBe('Acme');
    expect(spoken[0]?.inbox.kind).toBe('pipeline');
    expect(spoken[0]?.inbox.pipelineDealId).toBe(42);
    expect(spoken[0]?.inbox.spaceSlug).toBe('hypha-platform');
    expect(inboxCoherenceSlug(spoken[0]!.inbox)).toBe('42');
    expect(
      inboxFilterCounts([{ kind: 'pipeline', unread: 1 }]).pipeline,
    ).toEqual({ total: 1, unread: 1 });
    expect(inboxFilterCounts([{ kind: 'pipeline', unread: 1 }]).spaces).toEqual(
      { total: 1, unread: 1 },
    );

    // Logo must come from the pipeline label even when `spaces` is empty —
    // otherwise Hypha Energy opportunities render a blank circle.
    const logoFromLabel = channelRowsFromSnapshots(
      [
        {
          roomId: '!deal:hs',
          roomType: 'io.hypha.room.pipeline',
          name: 'Acme room',
          aliases: [],
          preview: 'Can we move this forward?',
          mine: false,
          lastTs: recent,
          unread: 1,
        },
      ],
      {
        spaces: [],
        signals: [],
        proposals: [],
        contexts: [],
        quests: [],
        pipelines: [
          {
            roomId: '!deal:hs',
            title: 'Acme',
            dealId: 42,
            spaceSlug: 'hypha-energy',
            spaceTitle: 'Hypha Energy',
            rootSlug: 'hypha',
            rootTitle: 'Hypha',
            logoUrl: 'https://example.com/hypha-energy.png',
          },
        ],
      },
      'Network',
      now,
    );
    expect(logoFromLabel[0]?.logoUrl).toBe(
      'https://example.com/hypha-energy.png',
    );
    expect(logoFromLabel[0]?.inbox.logoUrl).toBe(
      'https://example.com/hypha-energy.png',
    );
  });

  it('uses the room logo when the channel label missed the space mark', () => {
    const now = Date.UTC(2026, 5, 1);
    const recent = now - 60_000;
    const [row] = channelRowsFromSnapshots(
      [
        {
          roomId: '!deal:hs',
          roomType: 'io.hypha.room.pipeline',
          name: 'Mariahoeve',
          aliases: [],
          preview: 'test',
          mine: true,
          lastTs: recent,
          unread: 0,
        },
      ],
      {
        spaces: [],
        signals: [],
        proposals: [],
        contexts: [],
        quests: [],
        pipelines: [],
        roomLogos: { '!deal:hs': 'https://example.com/hypha.png' },
      },
      'Network',
      now,
    );
    expect(row?.logoUrl).toBe('https://example.com/hypha.png');
  });

  it('lists a pipeline conversation only after it has a message', () => {
    expect(inboxKindForRoomType('io.hypha.room.pipeline')).toBe('pipeline');
    expect(rowMatchesInboxFilter('pipeline', 'pipeline')).toBe(true);
    expect(rowMatchesInboxFilter('pipeline', 'spaces')).toBe(true);
    expect(rowMatchesInboxFilter('pipeline', 'signals')).toBe(false);
    expect(inboxFilterIsListed('pipeline', { total: 0 })).toBe(false);
    expect(inboxFilterIsListed('signals', { total: 0 })).toBe(true);
    expect(inboxFilterIsListed('pipeline', { total: 1 })).toBe(true);

    const pipelineContext = {
      ...context,
      pipelines: [
        {
          roomId: '!deal:hs',
          title: 'Acme',
          dealId: 42,
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
          rootSlug: 'hypha',
          rootTitle: 'Hypha',
        },
      ],
    };
    const quiet = channelRowsFromSnapshots(
      [
        {
          roomId: '!deal:hs',
          roomType: 'io.hypha.room.pipeline',
          name: 'Acme',
          aliases: [],
          preview: '',
          mine: false,
          lastTs: null,
          unread: 0,
        },
      ],
      pipelineContext,
      'Network',
      now,
    );
    expect(quiet).toEqual([]);
    const spoken = channelRowsFromSnapshots(
      [
        {
          roomId: '!deal:hs',
          roomType: 'io.hypha.room.pipeline',
          name: 'Acme room',
          aliases: [],
          preview: 'Can we move this forward?',
          mine: false,
          lastTs: recent,
          unread: 1,
        },
      ],
      pipelineContext,
      'Network',
      now,
    );
    expect(spoken).toHaveLength(1);
    expect(spoken[0]?.name).toBe('Acme');
    expect(spoken[0]?.inbox.kind).toBe('pipeline');
    expect(spoken[0]?.inbox.pipelineDealId).toBe(42);
    expect(
      inboxFilterCounts([{ kind: 'pipeline', unread: 1 }]).pipeline,
    ).toEqual({ total: 1, unread: 1 });
    expect(inboxFilterCounts([{ kind: 'pipeline', unread: 1 }]).spaces).toEqual(
      { total: 1, unread: 1 },
    );
  });

  it('treats only joined rooms as Direct conversations for totals', () => {
    expect(isInboxDirectConversation({ roomId: '!dm:hs' })).toBe(true);
    expect(isInboxDirectConversation({ roomId: null })).toBe(false);
    expect(isInboxDirectConversation({ roomId: '  ' })).toBe(false);
  });

  it('keeps unread totals when the painted list is only the first screen', () => {
    const rows = Array.from({ length: 20 }, (_, index) => ({
      kind: 'dm' as const,
      unread: index === 0 || index === 14 ? 3 : 0,
    }));
    const counts = inboxFilterCounts(rows);
    const page = inboxListWindow(rows, INBOX_LIST_PAGE);
    expect(page.rows).toHaveLength(INBOX_LIST_PAGE);
    expect(page.hasMore).toBe(true);
    expect(counts.all.unread).toBe(6);
    expect(inboxFilterCounts(page.rows).all.unread).toBe(3);
  });
});

describe('messages inbox context', () => {
  it('reads the space and ecosystem from aliases that already exist', () => {
    expect(aliasLocalpart('#hypha-public-hypha-platform:example.org')).toBe(
      'hypha-public-hypha-platform',
    );
    const place = resolveInboxPlace(
      {
        roomId: '!public:hs',
        roomType: 'io.hypha.room.space-public',
        aliases: ['#hypha-public-hypha-platform:example.org'],
      },
      context,
    );
    expect(place).toMatchObject({
      kind: 'space-public',
      spaceTitle: 'Hypha Platform',
      ecosystemTitle: 'Hypha',
    });
    expect(inboxContextLine(place!, null)).toBe('Hypha Platform · Hypha');
  });

  it('names the signal, its type, the space, and the ecosystem root', () => {
    const place = resolveInboxPlace(
      {
        roomId: '!signal:hs',
        roomType: 'io.hypha.room.signal',
        aliases: [],
      },
      context,
    );
    expect(place?.signalTitle).toBe('Roadmap page');
    expect(inboxContextLine(place!, 'Need')).toBe(
      'Need · Hypha Platform · Hypha',
    );
    expect(
      channelDisplayName({ name: 'old room name' }, place!, 'Network'),
    ).toBe('Roadmap page');
  });

  it('builds a row from the existing room id when the member is notified and the channel is active', () => {
    const [row] = channelRowsFromSnapshots(
      [
        {
          roomId: '!signal:hs',
          roomType: 'io.hypha.room.signal',
          name: 'old room name',
          aliases: [],
          preview: 'hello',
          mine: false,
          lastTs: recent,
          unread: 1,
        },
      ],
      context,
      'Network',
      now,
    );
    expect(row?.roomId).toBe('!signal:hs');
    expect(row?.name).toBe('Roadmap page');
    expect(row?.inbox.kind).toBe('signal');
    expect(row?.person.id).toBeLessThan(0);
  });

  it('hides a withdrawn proposal chat even when it still has comments', () => {
    // Server drops withdrawn ids from context.proposals; the room type alone
    // must not keep it in Spaces → Proposals (or All).
    const withoutWithdrawn = {
      ...context,
      proposals: [] as InboxContext['proposals'],
    };
    const rows = channelRowsFromSnapshots(
      [
        {
          roomId: '!withdrawn:hs',
          roomType: 'io.hypha.room.proposal',
          name: 'Genesis IP Contribution',
          aliases: [],
          preview: 'still talking here',
          mine: false,
          lastTs: recent,
          unread: 3,
        },
      ],
      withoutWithdrawn,
      'Network',
      now,
    );
    expect(rows).toEqual([]);
    expect(
      channelIsRelevantToMember(
        { roomId: '!withdrawn:hs', onSignalTeam: false },
        {
          kind: 'proposal',
          spaceTitle: 'Hypha Platform',
          spaceSlug: 'hypha-platform',
          logoUrl: null,
          ecosystemTitle: 'Hypha',
          ecosystemSlug: 'hypha',
          signalTitle: null,
          signalType: null,
          signalSlug: null,
          questTitle: null,
          questSlug: null,
          proposalTitle: 'Genesis IP Contribution',
          proposalSlug: 'genesis-ip',
          contextSectionKey: null,
          contextSectionTitle: null,
          pipelineTitle: null,
          pipelineDealId: null,
        },
        withoutWithdrawn,
      ),
    ).toBe(false);
  });

  it('shows a proposal chat only to a member who can vote on it', () => {
    const voting = {
      ...context,
      proposals: [
        {
          roomId: '!proposal:hs',
          title: 'Garden vote',
          slug: 'garden-vote',
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
          rootSlug: 'hypha',
          rootTitle: 'Hypha',
        },
        {
          roomId: '!quiet:hs',
          title: 'Quiet vote',
          slug: 'quiet-vote',
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
          rootSlug: 'hypha',
          rootTitle: 'Hypha',
        },
      ],
    };
    const rows = channelRowsFromSnapshots(
      [
        {
          roomId: '!proposal:hs',
          roomType: 'io.hypha.room.proposal',
          name: 'old room name',
          aliases: [],
          preview: 'please vote',
          mine: false,
          lastTs: recent,
          unread: 1,
        },
        {
          roomId: '!quiet:hs',
          roomType: 'io.hypha.room.proposal',
          name: 'Quiet',
          aliases: [],
          preview: '',
          mine: false,
          lastTs: recent,
          unread: 0,
        },
        {
          roomId: '!other:hs',
          roomType: 'io.hypha.room.proposal',
          name: 'Other',
          aliases: [],
          preview: 'hidden',
          mine: false,
          lastTs: recent,
          unread: 0,
        },
      ],
      voting,
      'Network',
      now,
    );
    expect(rows.map((row) => row.roomId)).toEqual(['!proposal:hs']);
    expect(rows[0]?.name).toBe('Garden vote');
    expect(inboxContextHref('en', rows[0]?.inbox)).toBe(
      '/en/dho/hypha-platform/agreements/proposal/garden-vote',
    );
    expect(inboxContextLine(rows[0]!.inbox, null)).toBe(
      'Hypha Platform · Hypha',
    );
    expect(inboxCoherenceSlug(rows[0]!.inbox)).toBe('');
  });

  it('opens a proposal room as itself when that room is also labeled as a signal', () => {
    // A signal message can mention a proposal. The proposal row still has to
    // open its own room: copying the signal slug makes Messages write
    // `?signal=` and the desktop panel then replaces the proposal thread.
    const shared = {
      ...context,
      signals: [
        ...context.signals,
        {
          roomId: '!shared:hs',
          title: 'Improvement for the Space overview page',
          type: 'Need',
          slug: 'coh-bf941f78',
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
          rootSlug: 'hypha',
          rootTitle: 'Hypha',
          notified: true,
        },
      ],
      proposals: [
        {
          roomId: '!shared:hs',
          title: 'Antipartido x Hypha',
          slug: 'antipartido-x-hypha-d7265be4',
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
          rootSlug: 'hypha',
          rootTitle: 'Hypha',
        },
        {
          roomId: '!proposal:hs',
          title: 'Garden vote',
          slug: 'garden-vote',
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
          rootSlug: 'hypha',
          rootTitle: 'Hypha',
        },
      ],
    };
    const rows = channelRowsFromSnapshots(
      [
        {
          roomId: '!shared:hs',
          roomType: 'io.hypha.room.proposal',
          name: 'Antipartido x Hypha',
          aliases: [],
          preview: 'You mentioned proposal discussion',
          mine: true,
          lastTs: recent,
          unread: 0,
        },
        {
          roomId: '!proposal:hs',
          roomType: 'io.hypha.room.proposal',
          name: 'Garden vote',
          aliases: [],
          preview: 'please vote',
          mine: false,
          lastTs: recent,
          unread: 0,
        },
        {
          roomId: '!signal:hs',
          roomType: 'io.hypha.room.signal',
          name: 'Roadmap page',
          aliases: [],
          preview: 'hello',
          mine: false,
          lastTs: recent,
          unread: 0,
        },
      ],
      shared,
      'Network',
      now,
    );
    const proposal = rows.find((row) => row.roomId === '!shared:hs');
    const otherProposal = rows.find((row) => row.roomId === '!proposal:hs');
    const signal = rows.find((row) => row.roomId === '!signal:hs');
    expect(proposal?.inbox.kind).toBe('proposal');
    expect(proposal?.name).toBe('Antipartido x Hypha');
    expect(proposal?.inbox.proposalSlug).toBe('antipartido-x-hypha-d7265be4');
    expect(proposal?.inbox.signalSlug).toBeNull();
    expect(inboxCoherenceSlug(proposal!.inbox)).toBe('');
    expect(inboxCoherenceSlug(otherProposal!.inbox)).toBe('');
    expect(signal?.inbox.kind).toBe('signal');
    expect(inboxCoherenceSlug(signal!.inbox)).toBe('roadmap-page');
    expect(
      rows
        .filter((row) => row.inbox.kind === 'proposal')
        .map((row) => row.roomId)
        .sort(),
    ).toEqual(['!proposal:hs', '!shared:hs']);
  });

  it('hides proposal chats that still have no messages', () => {
    const voting = {
      ...context,
      proposals: [
        {
          roomId: '!empty:hs',
          title: 'Invite Member',
          slug: 'invite-member',
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
          rootSlug: 'hypha',
          rootTitle: 'Hypha',
        },
      ],
    };
    const rows = channelRowsFromSnapshots(
      [
        {
          roomId: '!empty:hs',
          roomType: 'io.hypha.room.proposal',
          name: 'Invite Member',
          aliases: [],
          preview: '',
          mine: false,
          lastTs: recent,
          unread: 0,
        },
      ],
      voting,
      'Network',
      now,
    );
    expect(rows).toEqual([]);
  });

  it('keeps an unread proposal chat even when the preview is still blank', () => {
    const voting = {
      ...context,
      proposals: [
        {
          roomId: '!unread-proposal:hs',
          title: 'Invite Member',
          slug: 'invite-member',
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
          rootSlug: 'hypha',
          rootTitle: 'Hypha',
        },
      ],
    };
    const [row] = channelRowsFromSnapshots(
      [
        {
          roomId: '!unread-proposal:hs',
          roomType: 'io.hypha.room.proposal',
          name: 'Invite Member',
          aliases: [],
          preview: '',
          mine: false,
          lastTs: recent,
          unread: 2,
        },
      ],
      voting,
      'Network',
      now,
    );
    expect(row?.roomId).toBe('!unread-proposal:hs');
    expect(row?.unread).toBe(2);
  });

  describe('Context section chats', () => {
    const sectionContext: InboxContext = {
      ...context,
      contexts: [
        {
          roomId: '!mission:hs',
          sectionKey: 'mission',
          title: 'Mission',
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
          rootSlug: 'hypha',
          rootTitle: 'Hypha',
        },
        {
          roomId: '!vision:hs',
          sectionKey: 'vision',
          title: 'Vision',
          spaceSlug: 'hypha-platform',
          spaceTitle: 'Hypha Platform',
          rootSlug: 'hypha',
          rootTitle: 'Hypha',
        },
      ],
    };
    const snapshot = (
      roomId: string,
      preview: string,
      unread: number,
      lastTs: number | null = recent,
    ) => ({
      roomId,
      roomType: 'io.hypha.room.context',
      name: 'Mission · Hypha Platform',
      aliases: [],
      preview,
      mine: false,
      lastTs,
      unread,
    });

    it('lists a started section discussion under Spaces → Context', () => {
      expect(inboxKindForRoomType('io.hypha.room.context')).toBe('context');
      expect(rowMatchesInboxFilter('context', 'context')).toBe(true);
      expect(rowMatchesInboxFilter('context', 'spaces')).toBe(true);
      expect(rowMatchesInboxFilter('context', 'rooms')).toBe(false);
      expect(rowMatchesInboxFilter('context', 'proposals')).toBe(false);

      const [row] = channelRowsFromSnapshots(
        [snapshot('!mission:hs', 'What is our purpose?', 1, quiet)],
        sectionContext,
        'Network',
        now,
      );
      expect(row?.name).toBe('Mission');
      expect(row?.inbox.kind).toBe('context');
      expect(row?.unread).toBe(1);
      expect(inboxContextLine(row!.inbox, null)).toBe('Hypha Platform · Hypha');
      expect(inboxContextHref('en', row?.inbox)).toBe(
        '/en/dho/hypha-platform/compass?section=mission',
      );
      expect(
        inboxFilterCounts([{ kind: row!.inbox.kind, unread: row!.unread }])
          .context,
      ).toEqual({
        total: 1,
        unread: 1,
      });
    });

    it('hides a section room nobody has written in yet', () => {
      const rows = channelRowsFromSnapshots(
        [snapshot('!vision:hs', '', 0)],
        sectionContext,
        'Network',
        now,
      );
      expect(rows).toEqual([]);
    });

    it('keeps an unread section chat while its preview is still loading', () => {
      const [row] = channelRowsFromSnapshots(
        [snapshot('!vision:hs', '', 3)],
        sectionContext,
        'Network',
        now,
      );
      expect(row?.roomId).toBe('!vision:hs');
      expect(row?.unread).toBe(3);
    });

    it('hides section rooms of spaces the member is not in', () => {
      const rows = channelRowsFromSnapshots(
        [snapshot('!elsewhere:hs', 'hello', 2)],
        sectionContext,
        'Network',
        now,
      );
      expect(rows).toEqual([]);
    });
  });

  it('hides a signal the member is not on and has not been notified about', () => {
    const quietContext = {
      ...context,
      signals: [{ ...context.signals[0]!, notified: false }],
    };
    const rows = channelRowsFromSnapshots(
      [
        {
          roomId: '!signal:hs',
          roomType: 'io.hypha.room.signal',
          name: 'Roadmap page',
          aliases: [],
          preview: 'hello',
          mine: false,
          lastTs: recent,
          unread: 0,
        },
      ],
      quietContext,
      'Network',
      now,
    );
    expect(rows).toEqual([]);
  });

  it('keeps a signal when the member is on the team, even if they are not an assignee', () => {
    const quietContext = {
      ...context,
      signals: [{ ...context.signals[0]!, notified: false }],
    };
    const [row] = channelRowsFromSnapshots(
      [
        {
          roomId: '!signal:hs',
          roomType: 'io.hypha.room.signal',
          name: 'Roadmap page',
          aliases: [],
          preview: 'hello',
          mine: false,
          lastTs: recent,
          unread: 0,
          onSignalTeam: true,
        },
      ],
      quietContext,
      'Network',
      now,
    );
    expect(row?.name).toBe('Roadmap page');
    expect(
      channelIsRelevantToMember(
        { roomId: '!signal:hs', onSignalTeam: true },
        row!.inbox,
        quietContext,
      ),
    ).toBe(true);
  });

  it('shows a member space and its ecosystem, and hides quiet or unrelated channels', () => {
    expect(channelHasRecentActivity(recent, now)).toBe(true);
    expect(channelHasRecentActivity(quiet, now)).toBe(false);
    expect(channelHasRecentActivity(null, now)).toBe(false);
    const rows = channelRowsFromSnapshots(
      [
        {
          roomId: '!space:hs',
          roomType: 'io.hypha.room.space',
          name: 'Hypha Platform',
          aliases: [],
          preview: 'hello',
          mine: false,
          lastTs: recent,
          unread: 2,
        },
        {
          roomId: '!other:hs',
          roomType: 'io.hypha.room.space',
          name: 'Somewhere else',
          aliases: [],
          preview: 'hello',
          mine: false,
          lastTs: recent,
          unread: 0,
        },
        {
          roomId: '!quiet:hs',
          roomType: 'io.hypha.room.space',
          name: 'Hypha Platform',
          aliases: [],
          preview: '',
          mine: false,
          lastTs: quiet,
          unread: 0,
        },
        {
          roomId: '!public:hs',
          roomType: 'io.hypha.room.space-public',
          name: 'Elsewhere',
          aliases: ['#hypha-public-elsewhere:example.org'],
          preview: 'hello',
          mine: false,
          lastTs: recent,
          unread: 0,
        },
        {
          roomId: '!eco:hs',
          roomType: 'io.hypha.room.ecosystem',
          name: 'Hypha',
          aliases: ['#hypha-ecosystem-hypha:example.org'],
          preview: 'across spaces',
          mine: false,
          lastTs: recent,
          unread: 0,
        },
        {
          roomId: '!net:hs',
          roomType: 'io.hypha.room.network',
          name: 'Network',
          aliases: ['#hypha-network:example.org'],
          preview: 'announcement',
          mine: false,
          lastTs: recent,
          unread: 1,
        },
      ],
      context,
      'Network',
      now,
    );
    expect(rows.map((row) => row.roomId)).toEqual([
      '!space:hs',
      '!other:hs',
      '!eco:hs',
      '!net:hs',
    ]);
  });

  it('keeps a signal you are notified about even when the room has been quiet', () => {
    const [row] = channelRowsFromSnapshots(
      [
        {
          roomId: '!signal:hs',
          roomType: 'io.hypha.room.signal',
          name: 'Roadmap page',
          aliases: [],
          preview: '',
          mine: false,
          lastTs: quiet,
          unread: 0,
        },
      ],
      context,
      'Network',
      now,
    );
    expect(row?.roomId).toBe('!signal:hs');
  });

  it('keeps the network channel when its last message is old or not loaded yet', () => {
    const rows = channelRowsFromSnapshots(
      [
        {
          roomId: '!quiet-net:hs',
          roomType: 'io.hypha.room.network',
          name: 'Network',
          aliases: ['#hypha-network:example.org'],
          preview: '',
          mine: false,
          lastTs: null,
          unread: 0,
        },
      ],
      { spaces: [], signals: [] },
      'Network',
      now,
    );
    expect(rows.map((row) => row.roomId)).toEqual(['!quiet-net:hs']);
  });

  it('shows the network channel for everyone when it has a recent message', () => {
    const rows = channelRowsFromSnapshots(
      [
        {
          roomId: '!net:hs',
          roomType: 'io.hypha.room.network',
          name: 'Network',
          aliases: ['#hypha-network:example.org'],
          preview: 'announcement',
          mine: false,
          lastTs: recent,
          unread: 1,
        },
        {
          roomId: '!quiet-net:hs',
          roomType: 'io.hypha.room.network',
          name: 'Network',
          aliases: ['#hypha-network:example.org'],
          preview: '',
          mine: false,
          lastTs: quiet,
          unread: 0,
        },
      ],
      { spaces: [], signals: [] },
      'Network',
      now,
    );
    expect(rows.map((row) => row.roomId)).toEqual(['!net:hs']);
  });

  it('shows a Hypha room, its ecosystem, and the network when they were created before room types', () => {
    const hypha: InboxContext = {
      spaces: [
        ...context.spaces,
        {
          id: 1,
          slug: 'hypha',
          title: 'Hypha',
          parentId: null,
          chatRoomId: '!hypha-space:hs',
          logoUrl: null,
          rootSlug: 'hypha',
          rootTitle: 'Hypha',
        },
      ],
      signals: context.signals,
    };
    const rows = channelRowsFromSnapshots(
      [
        {
          roomId: '!hypha-space:hs',
          roomType: '',
          name: 'Hypha',
          aliases: [],
          preview: 'from Gerardo',
          mine: false,
          lastTs: recent,
          unread: 2,
        },
        {
          roomId: '!eco:hs',
          roomType: '',
          name: 'Ecosystem',
          aliases: ['#hypha-ecosystem-hypha:example.org'],
          preview: 'across spaces',
          mine: false,
          lastTs: recent,
          unread: 0,
        },
        {
          roomId: '!net:hs',
          roomType: '',
          name: 'Network',
          aliases: ['#hypha-network:example.org'],
          preview: 'announcement',
          mine: false,
          lastTs: recent,
          unread: 1,
        },
        {
          roomId: '!dm:hs',
          roomType: 'io.hypha.room.dm',
          name: 'Gerardo',
          aliases: ['#hypha-network:example.org'],
          preview: 'hello',
          mine: false,
          lastTs: recent,
          unread: 0,
        },
      ],
      hypha,
      'Network',
      now,
    );
    expect(rows.map((row) => [row.roomId, row.inbox.kind])).toEqual([
      ['!hypha-space:hs', 'space'],
      ['!eco:hs', 'ecosystem'],
      ['!net:hs', 'network'],
    ]);
  });
});

describe('inboxContextHref', () => {
  const place: Omit<InboxPlace, 'kind'> = {
    spaceTitle: 'Hypha Platform',
    spaceSlug: 'hypha-platform',
    logoUrl: null,
    ecosystemTitle: 'Hypha',
    ecosystemSlug: 'hypha',
    signalTitle: 'Roadmap page',
    signalType: 'Need',
    signalSlug: 'roadmap-page',
    questTitle: 'Onboarding matcher',
    questSlug: 'onboarding-matcher',
    proposalTitle: 'Garden vote',
    proposalSlug: 'garden-vote',
    contextSectionKey: 'mission',
    contextSectionTitle: 'Mission',
    pipelineTitle: 'Acme',
    pipelineDealId: 42,
  };

  it('opens a signal, a space room, an ecosystem the member can enter, and the network', () => {
    expect(inboxContextHref('en', { ...place, kind: 'signal' })).toBe(
      '/en/dho/hypha-platform/coherence/signal/roadmap-page',
    );
    expect(inboxContextHref('en', { ...place, kind: 'space' })).toBe(
      '/en/dho/hypha-platform/overview?spaceChat=space',
    );
    expect(inboxContextHref('en', { ...place, kind: 'space-public' })).toBe(
      '/en/dho/hypha-platform/overview?spaceChat=public',
    );
    expect(inboxContextHref('en', { ...place, kind: 'ecosystem' })).toBe(
      '/en/dho/hypha-platform/overview?spaceChat=ecosystem',
    );
    expect(
      inboxContextHref('en', {
        ...place,
        kind: 'network',
        spaceSlug: null,
        ecosystemSlug: null,
      }),
    ).toBe('/en/network?spaceChat=network');
    expect(inboxContextHref('en', { ...place, kind: 'proposal' })).toBe(
      '/en/dho/hypha-platform/agreements/proposal/garden-vote',
    );
    expect(inboxContextHref('en', { ...place, kind: 'context' })).toBe(
      '/en/dho/hypha-platform/compass?section=mission',
    );
    expect(inboxContextHref('en', { ...place, kind: 'quest' })).toBe(
      '/en/dho/hypha-platform/quests/quest/onboarding-matcher',
    );
    expect(inboxCoherenceSlug({ ...place, kind: 'quest' })).toBe(
      'onboarding-matcher',
    );
    expect(inboxCoherenceSlug({ ...place, kind: 'signal' })).toBe(
      'roadmap-page',
    );
    expect(inboxCoherenceSlug({ ...place, kind: 'proposal' })).toBe('');
    expect(inboxCoherenceSlug({ ...place, kind: 'space' })).toBe('');
    expect(inboxCoherenceSlug({ ...place, kind: 'context' })).toBe('');
    expect(inboxContextHref('en', { ...place, kind: 'pipeline' })).toBe(
      '/en/dho/hypha-platform/pipeline/deal/42',
    );
    expect(inboxCoherenceSlug({ ...place, kind: 'pipeline' })).toBe('42');
  });

  it('keeps direct and groups, and only this space’s channels', () => {
    expect(
      memberConversationInSpace({ kind: 'dm', spaceSlug: null }, 'hypha'),
    ).toBe(true);
    expect(
      memberConversationInSpace({ kind: 'group', spaceSlug: null }, 'hypha'),
    ).toBe(true);
    expect(
      memberConversationInSpace(
        { kind: 'dm', spaceSlug: 'other-space' },
        'hypha',
      ),
    ).toBe(false);
    expect(
      memberConversationInSpace({ kind: 'space', spaceSlug: 'hypha' }, 'hypha'),
    ).toBe(true);
    expect(
      memberConversationInSpace(
        { kind: 'signal', spaceSlug: 'other-space' },
        'hypha',
      ),
    ).toBe(false);
    expect(
      memberConversationInSpace(
        { kind: 'ecosystem', spaceSlug: 'hypha' },
        'hypha',
      ),
    ).toBe(false);
  });

  it('leaves direct chats in the inbox', () => {
    expect(inboxContextHref('en', { ...place, kind: 'dm' })).toBeNull();
  });
});
