import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What a client gets in a space the person did NOT choose for it (#2785): only what the space's
 * public settings open, whatever the person's own relation to it. The person here IS a member of
 * every space, the case that would leak. The access policy, the gate and the viewer rule are REAL;
 * chain reads are faked, and every content read is a recorder: "opened" means that the feature got
 * past the policy to its first content read, "closed" that it read no content at all.
 */

vi.mock('server-only', () => ({}));

const content = vi.hoisted(() => ({ reads: [] as string[] }));
const recorders = vi.hoisted(
  () => (names: string[]) =>
    Object.fromEntries(
      names.map((name) => [
        name,
        async () => {
          content.reads.push(name);
          throw new Error(`content read: ${name}`);
        },
      ]),
    ),
);

const levels = vi.hoisted(() => ({ discoverability: 0, access: 0 }));
/** On-chain ids whose level cannot be read now. */
const unreadable = vi.hoisted(() => new Set<number>());
const MEMBER = '0xabc0000000000000000000000000000000000001';
const CHOSEN = { id: 1, slug: 'chosen', web3SpaceId: 101 };
const UNCHOSEN = { id: 2, slug: 'unchosen', web3SpaceId: 102 };
const ME = '@me:hs';
const messagesInbox = vi.hoisted(() => ({
  context: null as unknown,
  session: null as Record<string, unknown> | null,
}));

vi.mock('../../access/chain-reads', () => ({
  ...recorders([
    'readSpaceGovernanceBatch',
    'readProposalOutcomeIds',
    'readProposalCoreBatch',
    'readIsProposalWithdrawn',
    'readProposalVoters',
    'readSpaceRoster',
  ]),
  readChainClock: async () => ({ nowSeconds: 1, asOf: 'now', asOfBlock: 1 }),
  readSpaceVisibilityBatch: async (ids: number[]) =>
    new Map(
      ids.filter((id) => !unreadable.has(id)).map((id) => [id, { ...levels }]),
    ),
  readMemberSpaceIds: async () => [101, 102],
  readDelegateSpaceIds: async () => [],
  readSpaceMembersBatch: async (ids: number[]) =>
    new Map(ids.map((id) => [id, { members: [MEMBER], executor: '0xe' }])),
  readDelegatorsBatch: async () => new Map(),
  readMemberAndDelegate: async () => ({ isMember: true, isDelegate: false }),
}));
vi.mock('../../space/server/is-on-chain-member-or-delegate', () => ({
  isOnChainMemberOrDelegate: async () => true,
}));
vi.mock('../../coherence/server/web3/get-member-voting-power', () => ({
  getMemberVotingPower: vi.fn(),
}));
vi.mock('../../data-access/organisation', () => ({
  readSpaceTree: async () => [],
}));
vi.mock('../../data-access/spaces', () => ({
  ...recorders(['findSpaceWithSubspacesBySlug', 'findSpaceById']),
  findSpaceHostFieldsBySlug: async (
    _request: unknown,
    { slug }: { slug: string },
  ) => {
    const space = [CHOSEN, UNCHOSEN].find((s) => s.slug === slug);
    return space
      ? { ...space, title: slug, parentId: null, pipelineEnabled: true }
      : null;
  },
}));
vi.mock('../../data-access/proposals', () =>
  recorders(['findProposalDocumentsPage', 'findProposalVoteRefBySlug']),
);
vi.mock('../../data-access/members', () =>
  recorders(['findPeopleByAddresses', 'findSpacesByAddresses']),
);
vi.mock('../../data-access/signals', () =>
  recorders([
    'readSignalWorkflowConfig',
    'selectSignalsPage',
    'countSignals',
    'summariseSignals',
    'selectTopSignalTags',
    'selectSignalUpvotes',
    'selectPersonDisplayNames',
    'selectTokenSymbolsByAddress',
  ]),
);
vi.mock('../../data-access/quests', () =>
  recorders([
    'readQuestsListing',
    'readQuestUpdatesPage',
    'listQuestTasksForQuest',
    'selectQuestProposalDocuments',
    'getQuestTaskBySlug',
    'listSpaceQuestDraftsForViewer',
    'getSpaceQuestDraftForViewer',
  ]),
);
vi.mock('../../data-access/space-context', () =>
  recorders(['syncSpaceContextProposalStatuses', 'getSpaceContextSection']),
);
vi.mock('../../data-access/signal-discussions', () => ({
  ...recorders([
    'findSignalRoom',
    'findRoomBindings',
    'selectMatrixAccountNames',
  ]),
  selectMatrixAccountPeople: async () => {
    content.reads.push('selectMatrixAccountPeople');
    return new Map();
  },
}));
vi.mock('../../data-access/person-matrix', () => ({
  ...recorders(['readPersonAttention']),
  openPersonMatrix: async () => {
    content.reads.push('openPersonMatrix');
    if (messagesInbox.session) {
      return {
        matrixUserIds: [ME],
        session: {
          kind: 'ok',
          matrixUserId: ME,
          session: messagesInbox.session,
        },
      };
    }
    throw new Error('content read: openPersonMatrix');
  },
}));
vi.mock('../../data-access/message-inbox', () => ({
  getMessageInboxContext: async () => {
    content.reads.push('getMessageInboxContext');
    if (messagesInbox.context) return messagesInbox.context;
    throw new Error('content read: getMessageInboxContext');
  },
}));
vi.mock('../../data-access/pipeline', () =>
  recorders(['readPipelineConfig', 'findDealsBySpaceId', 'findDealById']),
);
vi.mock('../../data-access/core-contributors', () =>
  recorders([
    'listSpaceCoreContributors',
    'getSpaceCoreContributorByPersonSlug',
    'listSpaceCoreContributorUpdates',
  ]),
);

import { filterSpacesForCaller } from '../../access/policy';
import { decideSpaceWrite } from '../../access/write-access';
import { clearChainFactsCaches } from '../../access/viewer-access';
import { createSharedReadCtx } from '../../data-access/shared-context';
import type { ReadCtx } from '../../data-access/types';
import type { Failure } from '../../access/failure';
import { getCompassSection } from '../get-compass-section';
import { getCompassSectionDiscussion } from '../get-compass-section-discussion';
import { getDeal } from '../get-deal';
import { getMyMembership } from '../get-my-membership';
import { getMyVote } from '../get-my-vote';
import { getPipelineConfig } from '../get-pipeline-config';
import { getQuest } from '../get-quest';
import { getQuestDraft } from '../get-quest-draft';
import { getQuestTask } from '../get-quest-task';
import { getSignal } from '../get-signal';
import { getSignalDiscussion } from '../get-signal-discussion';
import { getSpace } from '../get-space';
import { listCompassSections } from '../list-compass-sections';
import { listDeals } from '../list-deals';
import { listMembers } from '../list-members';
import { listProposals } from '../list-proposals';
import { listQuestDrafts } from '../list-quest-drafts';
import { listQuestTasks } from '../list-quest-tasks';
import { listQuests } from '../list-quests';
import { listSignals } from '../list-signals';
import { listChats } from '../list-chats';
import { listChatMessages } from '../list-chat-messages';
import { listCoreContributors } from '../list-core-contributors';
import { listCoreContributorUpdates } from '../list-core-contributor-updates';
import { EMPTY_INBOX } from '../messages/inbox';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';

const paging = { offset: 0, limit: 10 };
const spaceSlug = 'unchosen';
type Result = { ok: true; data: unknown } | Failure;
type Read = (spaceSlug: string, ctx: ReadCtx) => Promise<Result>;

/** Serves an unchosen space when it is publicly open. */
const OPEN: Record<string, Read> = {
  'get-space': (slug, ctx) => getSpace({ slug }, ctx),
  'list-proposals': (slug, ctx) =>
    listProposals({ spaceSlug: slug, paging }, ctx),
  'get-my-vote': (slug, ctx) =>
    getMyVote({ spaceSlug: slug, documentSlug: 'p' }, ctx),
  'list-members': (slug, ctx) => listMembers({ spaceSlug: slug, paging }, ctx),
  'list-signals': (slug, ctx) => listSignals({ spaceSlug: slug, paging }, ctx),
  'get-signal': (slug, ctx) =>
    getSignal({ spaceSlug: slug, signalSlug: 's' }, ctx),
  'list-quests': (slug, ctx) => listQuests({ spaceSlug: slug, paging }, ctx),
  'get-quest': (slug, ctx) =>
    getQuest({ spaceSlug: slug, questSlug: 'q', updates: paging }, ctx),
  'list-quest-tasks': (slug, ctx) =>
    listQuestTasks({ spaceSlug: slug, questSlug: 'q', paging }, ctx),
  'get-quest-task': (slug, ctx) =>
    getQuestTask({ spaceSlug: slug, questSlug: 'q', taskSlug: 't' }, ctx),
  'list-compass-sections': (slug, ctx) =>
    listCompassSections({ spaceSlug: slug }, ctx),
  'get-compass-section': (slug, ctx) =>
    getCompassSection({ spaceSlug: slug, sectionKey: 'mission' }, ctx),
  'list-core-contributors': (slug, ctx) =>
    listCoreContributors({ spaceSlug: slug }, ctx),
  'list-core-contributor-updates': (slug, ctx) =>
    listCoreContributorUpdates({ spaceSlug: slug, handle: 'ada', paging }, ctx),
};

/** Needs a chosen space, whatever the space's settings. */
const CLOSED: Record<string, Read> = {
  'get-signal-discussion': (slug, ctx) =>
    getSignalDiscussion(
      { spaceSlug: slug, signalSlug: 's', pageSize: 10 },
      ctx,
      { environment: 'test' },
    ),
  'get-compass-section-discussion': (slug, ctx) =>
    getCompassSectionDiscussion(
      { spaceSlug: slug, sectionKey: 'mission', pageSize: 10 },
      ctx,
      { environment: 'test' },
    ),
  'list-quest-drafts': (slug, ctx) => listQuestDrafts({ spaceSlug: slug }, ctx),
  'get-quest-draft': (slug, ctx) =>
    getQuestDraft({ spaceSlug: slug, draftId: 1 }, ctx),
  'get-pipeline-config': (slug, ctx) =>
    getPipelineConfig({ spaceSlug: slug }, ctx),
  'list-deals': (slug, ctx) =>
    listDeals({ spaceSlug: slug, paging } as never, ctx),
  'get-deal': (slug, ctx) => getDeal({ spaceSlug: slug, dealId: 1 }, ctx),
};

/** Covered on their own: the list and the membership rule (below and in `visibility.test.ts`). */
const ELSEWHERE = ['list-spaces', 'get-my-membership'];
/**
 * Space-bound Messages chats follow the discussion rule (chosen space, no
 * public-data fallback). Direct and Network are not space-owned. Tested below.
 */
const MESSAGES = ['list-chats', 'list-chat-messages'];
/** Not about a space. */
const NO_SPACE = ['get-me', 'get-operation'];

const ctxOf = (spaceGrants: number[] | null): ReadCtx =>
  ({
    channelId: 'test-channel',
    actor: {
      kind: 'user',
      person: { id: 7 },
      address: MEMBER,
      via: { clientId: 'c', scopes: ['signals:write'], spaceGrants },
    },
  } as never);

const run = async (read: Read, slug: string, grants: number[] | null) => {
  content.reads.length = 0;
  let result: Result | null = null;
  try {
    result = await read(slug, ctxOf(grants));
  } catch {
    // A feature that lets a content read's error through got past the policy.
  }
  return { result, opened: content.reads.length > 0 };
};

const setLevels = (discoverability: number, access: number) => {
  clearChainFactsCaches();
  Object.assign(levels, { discoverability, access });
};
const ALL_LEVELS = [0, 1, 2, 3].flatMap((d) =>
  [0, 1, 2, 3].map((a) => [d, a] as const),
);

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  unreadable.clear();
  setLevels(0, 0);
  messagesInbox.context = null;
  messagesInbox.session = null;
});

describe('a space the person did not choose, and is a member of', () => {
  it.each(Object.entries(OPEN))(
    '%s opens it only when its access level is public',
    async (_name, read) => {
      for (const [discoverability, access] of ALL_LEVELS) {
        setLevels(discoverability, access);
        const at = `discoverability ${discoverability}, access ${access}`;
        const { result, opened } = await run(read, spaceSlug, [1]);
        expect(opened, at).toBe(access === 0);
        if (access !== 0) {
          expect(result, at).toMatchObject({ ok: false, code: 'not_found' });
        }
      }
    },
  );

  it.each(Object.entries(CLOSED))(
    '%s stays closed, even when everything about the space is public',
    async (_name, read) => {
      for (const [discoverability, access] of ALL_LEVELS) {
        setLevels(discoverability, access);
        const { result, opened } = await run(read, spaceSlug, [1]);
        expect(opened).toBe(false);
        expect(result).toMatchObject({ ok: false, code: 'not_found' });
      }
    },
  );

  it.each(Object.entries({ ...OPEN, ...CLOSED }))(
    '%s opens it at every level once chosen, or with "all my spaces"',
    async (_name, read) => {
      for (const access of [0, 1, 2, 3]) {
        setLevels(3, access);
        expect((await run(read, spaceSlug, [2])).opened).toBe(true);
        expect((await run(read, spaceSlug, null)).opened).toBe(true);
      }
    },
  );

  it('membership answers when the space is publicly listed or open, as the `mine` list does', async () => {
    for (const [discoverability, access] of ALL_LEVELS) {
      setLevels(discoverability, access);
      const result = await getMyMembership({ spaceSlug }, ctxOf([1]));
      const at = `discoverability ${discoverability}, access ${access}`;
      if (discoverability === 0 || access === 0) {
        expect(result, at).toMatchObject({
          ok: true,
          data: { isMember: true },
        });
      } else {
        expect(result, at).toMatchObject({ ok: false, code: 'not_found' });
      }
    }
  });

  it('mentions come from the person’s own chat: the filter is refused, the order works without', async () => {
    const list = (input: object, grants: number[] | null) =>
      run(
        (slug, ctx) =>
          listSignals({ spaceSlug: slug, paging, ...input }, ctx, {
            environment: 'test',
          }),
        spaceSlug,
        grants,
      );
    const refused = await list({ needsMyResponse: true }, [1]);
    expect(refused.result).toMatchObject({ ok: false, code: 'not_chosen' });
    expect(content.reads).toEqual([]);
    await list({ order: 'relevance' }, [1]);
    expect(content.reads).toContain('readSignalWorkflowConfig');
    expect(content.reads).not.toContain('readPersonAttention');
    await list({ order: 'relevance' }, [2]);
    expect(content.reads).toContain('readPersonAttention');
  });

  it('a write is refused at every level, and allowed once chosen', async () => {
    for (const [discoverability, access] of ALL_LEVELS) {
      setLevels(discoverability, access);
      const write = (grants: number[] | null) =>
        decideSpaceWrite(UNCHOSEN, ctxOf(grants), { scope: 'signals:write' });
      expect(await write([1])).toMatchObject({ ok: false, code: 'not_found' });
      expect(await write([2])).toEqual({ ok: true });
      expect(await write(null)).toEqual({ ok: true });
    }
  });
});

describe('levels that cannot be read now', () => {
  const filter = (spaces: (typeof CHOSEN)[]) =>
    filterSpacesForCaller(spaces, ctxOf([CHOSEN.id]), { publicData: true });

  it('an unchosen space is reported apart, so a chosen one still opens without it', async () => {
    unreadable.add(UNCHOSEN.web3SpaceId);
    // Only unchosen rows: the sub-spaces or member spaces of a chosen space.
    expect(await filter([UNCHOSEN])).toMatchObject({
      visible: [],
      levelsUnreadable: false,
      publicUnreadable: true,
    });
    expect(await filter([CHOSEN, UNCHOSEN])).toMatchObject({
      visible: [CHOSEN],
      levelsUnreadable: false,
      publicUnreadable: true,
    });
  });

  it('a chosen space fails the read', async () => {
    unreadable.add(CHOSEN.web3SpaceId);
    expect(await filter([CHOSEN, UNCHOSEN])).toMatchObject({
      levelsUnreadable: true,
      publicUnreadable: false,
    });
  });
});

describe.each([
  ['read room by room', false],
  ['read from one /sync', true],
])(
  'Messages chats in a chosen and an unchosen private space, %s',
  (_name, synced) => {
    const NOW = Date.parse('2026-12-27T12:00:00.000Z');
    const HOUR = 60 * 60 * 1000;
    const DM = '!dm:hs';
    const NETWORK = '!network:hs';
    const NOT_JOINED = '!not-joined:hs';
    const rooms = {
      space: { chosen: '!chosen-space:hs', unchosen: '!unchosen-space:hs' },
      pub: { chosen: '!chosen-pub:hs', unchosen: '!unchosen-pub:hs' },
      signal: { chosen: '!chosen-sig:hs', unchosen: '!unchosen-sig:hs' },
      proposal: { chosen: '!chosen-prop:hs', unchosen: '!unchosen-prop:hs' },
      quest: { chosen: '!chosen-quest:hs', unchosen: '!unchosen-quest:hs' },
      pipeline: { chosen: '!chosen-pipe:hs', unchosen: '!unchosen-pipe:hs' },
      context: { chosen: '!chosen-ctx:hs', unchosen: '!unchosen-ctx:hs' },
      eco: { chosen: '!chosen-eco:hs', unchosen: '!unchosen-eco:hs' },
    };
    const unchosenRooms = Object.values(rooms).map((pair) => pair.unchosen);
    const chosenRooms = [
      DM,
      NETWORK,
      ...Object.values(rooms).map((pair) => pair.chosen),
    ];

    const inboxSpace = (space: typeof CHOSEN, chatRoomId: string) => ({
      id: space.id,
      slug: space.slug,
      title: space.slug,
      parentId: null,
      chatRoomId,
      logoUrl: null,
      web3SpaceId: space.web3SpaceId,
      rootSlug: space.slug,
      rootTitle: space.slug,
    });

    const owned = (
      roomId: string,
      space: typeof CHOSEN,
      extra: Record<string, unknown> = {},
    ) => ({
      roomId,
      title: roomId,
      slug: roomId.replace(/[^a-z]+/g, '-'),
      spaceSlug: space.slug,
      spaceTitle: space.slug,
      rootSlug: space.slug,
      rootTitle: space.slug,
      logoUrl: null,
      ...extra,
    });

    const joined = [
      DM,
      NETWORK,
      rooms.space.chosen,
      rooms.space.unchosen,
      rooms.pub.chosen,
      rooms.pub.unchosen,
      rooms.signal.chosen,
      rooms.signal.unchosen,
      rooms.proposal.chosen,
      rooms.proposal.unchosen,
      rooms.pipeline.chosen,
      rooms.pipeline.unchosen,
      rooms.context.chosen,
      rooms.context.unchosen,
      rooms.eco.chosen,
      rooms.eco.unchosen,
    ];

    const typeOf = (roomId: string): string | null => {
      if (roomId === DM) return HYPHA_ROOM_TYPES.dm;
      if (roomId === NETWORK) return HYPHA_ROOM_TYPES.network;
      if (roomId.endsWith('-space:hs')) return HYPHA_ROOM_TYPES.space;
      if (roomId.endsWith('-pub:hs')) return HYPHA_ROOM_TYPES.spacePublic;
      if (roomId.endsWith('-sig:hs')) return HYPHA_ROOM_TYPES.signal;
      if (roomId.endsWith('-prop:hs')) return HYPHA_ROOM_TYPES.proposal;
      if (roomId.endsWith('-pipe:hs')) return HYPHA_ROOM_TYPES.pipeline;
      if (roomId.endsWith('-ctx:hs')) return HYPHA_ROOM_TYPES.context;
      if (roomId.endsWith('-eco:hs')) return HYPHA_ROOM_TYPES.ecosystem;
      return null;
    };

    beforeEach(() => {
      // Only Date: what counts as recent uses it, and the requests need the real timers.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(NOW);
      setLevels(3, 3);
      messagesInbox.context = {
        ...EMPTY_INBOX,
        spaces: [
          inboxSpace(CHOSEN, rooms.space.chosen),
          inboxSpace(UNCHOSEN, rooms.space.unchosen),
        ],
        signals: [
          owned(rooms.signal.chosen, CHOSEN, { type: 'need', notified: true }),
          owned(rooms.signal.unchosen, UNCHOSEN, {
            type: 'need',
            notified: true,
          }),
        ],
        proposals: [
          owned(rooms.proposal.chosen, CHOSEN),
          owned(rooms.proposal.unchosen, UNCHOSEN),
        ],
        quests: [
          owned(rooms.quest.chosen, CHOSEN),
          owned(rooms.quest.unchosen, UNCHOSEN),
        ],
        pipelines: [
          owned(rooms.pipeline.chosen, CHOSEN, { dealId: 11 }),
          owned(rooms.pipeline.unchosen, UNCHOSEN, { dealId: 22 }),
        ],
        contexts: [
          owned(rooms.context.chosen, CHOSEN, { sectionKey: 'mission' }),
          owned(rooms.context.unchosen, UNCHOSEN, { sectionKey: 'mission' }),
        ],
      };
      const session = {
        joinedRooms: async () => joined,
        syncRooms: async () => {
          const answer = new Map<string, unknown>();
          // More than was asked for: a room outside `joined_rooms` must not get in.
          for (const roomId of synced ? [...joined, NOT_JOINED] : []) {
            const state = new Map<string, unknown>([
              [
                'm.room.create',
                { type: typeOf(roomId) ?? HYPHA_ROOM_TYPES.dm },
              ],
            ]);
            for (const type of ['m.room.name', 'm.room.canonical_alias']) {
              const content = await session.state(roomId, type);
              if (content) state.set(type, content);
            }
            answer.set(roomId, {
              state,
              heroes: [],
              joinedCount: 1,
              invitedCount: 0,
              messages: (await session.messages(roomId)).chunk,
              limited: false,
            });
          }
          return answer;
        },
        joinedMembers: async () => [{ userId: ME, displayName: 'Me' }],
        roomType: async (roomId: string) => typeOf(roomId),
        state: async (roomId: string, type: string) => {
          if (type === 'io.hypha.room.archived') return null;
          if (type === 'm.room.name') return { name: roomId };
          if (type === 'm.room.canonical_alias') {
            if (roomId === rooms.eco.chosen) {
              return { alias: '#hypha-ecosystem-chosen:hs' };
            }
            if (roomId === rooms.eco.unchosen) {
              return { alias: '#hypha-ecosystem-unchosen:hs' };
            }
            if (roomId === rooms.pub.chosen) {
              return { alias: '#hypha-public-chosen:hs' };
            }
            if (roomId === rooms.pub.unchosen) {
              return { alias: '#hypha-public-unchosen:hs' };
            }
          }
          return null;
        },
        messages: async (roomId: string) => {
          const event = (
            id: string,
            ts: number,
            body: string,
          ): Record<string, unknown> => ({
            type: 'm.room.message',
            event_id: id,
            sender: ME,
            origin_server_ts: ts,
            content: { msgtype: 'm.text', body },
          });
          if (roomId === rooms.signal.unchosen) {
            return {
              chunk: [event('$un', NOW - 0.5 * HOUR, 'unchosen')],
              end: null,
            };
          }
          if (roomId === rooms.signal.chosen) {
            return {
              chunk: [event('$ch', NOW - HOUR, 'chosen')],
              end: null,
            };
          }
          if (roomId === DM) {
            return {
              chunk: [event('$dm', NOW - 2 * HOUR, 'direct')],
              end: null,
            };
          }
          return {
            chunk: [{ origin_server_ts: NOW - HOUR }],
            end: null,
          };
        },
        send: async () => {
          throw new Error('a read must never send');
        },
        join: async () => {
          throw new Error('a read must never join');
        },
      };
      messagesInbox.session = session;
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const chats = (grants: number[] | null) =>
      listChats({ paging: { offset: 0, limit: 50 } }, ctxOf(grants), {
        environment: 'test',
      });
    const messages = (
      grants: number[] | null,
      input: Record<string, unknown> = {},
    ) =>
      listChatMessages({ pageSize: 20, ...input } as never, ctxOf(grants), {
        environment: 'test',
        now: () => NOW,
      });

    it('lists and reads only the chosen space, and Direct and Network', async () => {
      const listed = await chats([CHOSEN.id]);
      expect(listed.ok).toBe(true);
      if (!listed.ok) return;
      const ids = listed.data.items.map((c) => c.roomId);
      expect([...ids].sort()).toEqual([...chosenRooms].sort());
      expect(ids.some((id) => unchosenRooms.includes(id))).toBe(false);
      expect(listed.data.total).toBe(chosenRooms.length);

      const firstPage = await listChats(
        { paging: { offset: 0, limit: 1 } },
        ctxOf([CHOSEN.id]),
        { environment: 'test' },
      );
      expect(firstPage.ok).toBe(true);
      if (!firstPage.ok) return;
      expect(firstPage.data.items).toHaveLength(1);
      expect(unchosenRooms).not.toContain(firstPage.data.items[0]?.roomId);
      expect(firstPage.data.total).toBe(chosenRooms.length);
      const rest = await listChats(
        { paging: { offset: 1, limit: 50 } },
        ctxOf([CHOSEN.id]),
        { environment: 'test' },
      );
      expect(rest.ok).toBe(true);
      if (!rest.ok) return;
      expect(
        rest.data.items.some((c) => unchosenRooms.includes(c.roomId)),
      ).toBe(false);

      const unscoped = await messages([CHOSEN.id]);
      expect(unscoped.ok).toBe(true);
      if (!unscoped.ok) return;
      expect(unscoped.data.items.map((m) => m.id)).toEqual(['$ch', '$dm']);

      const page = await messages([CHOSEN.id], { pageSize: 1 });
      expect(page.ok).toBe(true);
      if (!page.ok) return;
      expect(page.data.items.map((m) => m.id)).toEqual(['$ch']);
      const next = await messages([CHOSEN.id], {
        pageSize: 1,
        after: page.data.nextAfter,
      });
      expect(next.ok).toBe(true);
      if (!next.ok) return;
      expect(next.data.items.map((m) => m.id)).toEqual(['$dm']);

      const namedUnchosen = await messages([CHOSEN.id], {
        roomId: rooms.signal.unchosen,
      });
      expect(namedUnchosen).toMatchObject({ ok: false, code: 'not_found' });
      const namedChosen = await messages([CHOSEN.id], {
        roomId: rooms.signal.chosen,
      });
      expect(namedChosen.ok).toBe(true);
      if (!namedChosen.ok) return;
      expect(namedChosen.data.items.map((m) => m.id)).toEqual(['$ch']);

      const allSpaces = await chats(null);
      expect(allSpaces.ok).toBe(true);
      if (!allSpaces.ok) return;
      expect(allSpaces.data.items.map((c) => c.roomId)).toEqual(
        expect.arrayContaining([...chosenRooms, ...unchosenRooms]),
      );
    });
  },
);

/** Serve a space another channel shares (#2785); everything else is closed to it. */
const SHARED = [
  'get-space',
  'list-proposals',
  'get-my-vote',
  'get-my-membership',
];

/** Lists only the spaces other channels share; tested on real databases with the v2 list. */
const SHARED_LIST = 'list-shared-spaces';

describe('a space shared from another channel, which the person is a member of', () => {
  const READS: Record<string, Read> = {
    ...OPEN,
    ...CLOSED,
    'get-my-membership': (slug, ctx) =>
      getMyMembership({ spaceSlug: slug }, ctx),
  };
  const readShared = async (read: Read) => {
    content.reads.length = 0;
    const ctx = createSharedReadCtx({
      channelId: 'sharing-channel',
      actor: { kind: 'visitor', address: MEMBER },
      web3SpaceId: 1,
    });
    const result = await read(spaceSlug, ctx as unknown as ReadCtx).catch(
      () => null,
    );
    return { result, opened: content.reads.length > 0 };
  };

  it.each(Object.entries(READS))('%s', async (name, read) => {
    for (const [discoverability, access] of ALL_LEVELS) {
      setLevels(discoverability, access);
      const at = `discoverability ${discoverability}, access ${access}`;
      const { result, opened } = await readShared(read);
      if (SHARED.includes(name) && access === 0) {
        expect(opened || result?.ok === true, at).toBe(true);
      } else {
        expect(opened, at).toBe(false);
        // Some refuse before they look: they need the person's own account here.
        expect(result, at).toMatchObject({ ok: false });
      }
    }
  });
});

describe('a feature is closed for unchosen spaces until it is marked', () => {
  const FEATURES = path.resolve(__dirname, '..');
  const folders = readdirSync(FEATURES, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== '__tests__')
    .map((entry) => entry.name);

  it('every read feature is in this suite: add a new one to OPEN or CLOSED', () => {
    expect(folders.filter((name) => /^(get|list)-/.test(name)).sort()).toEqual(
      [
        ...Object.keys(OPEN),
        ...Object.keys(CLOSED),
        ...ELSEWHERE,
        ...MESSAGES,
        ...NO_SPACE,
        SHARED_LIST,
      ].sort(),
    );
  });

  it('only these files serve shared spaces', () => {
    const marked = readdirSync(FEATURES, { recursive: true, encoding: 'utf8' })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => file.endsWith('.ts') && !file.includes('__tests__'))
      .filter((file) =>
        /\b(sharedData|SharedReadCtx|SharedSourceCtx)\b/.test(
          readFileSync(path.join(FEATURES, file), 'utf8'),
        ),
      );
    expect(marked.sort()).toEqual(
      [...SHARED, SHARED_LIST].map((name) => `${name}/index.ts`).sort(),
    );
  });

  it('only these files serve public data of unchosen spaces', () => {
    const marked = readdirSync(FEATURES, { recursive: true, encoding: 'utf8' })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => file.endsWith('.ts') && !file.includes('__tests__'))
      .filter((file) =>
        /\bpublicData\b/.test(readFileSync(path.join(FEATURES, file), 'utf8')),
      );
    // `get-quest-task` reads through `list-quest-tasks`.
    expect(marked.sort()).toEqual(
      [...Object.keys(OPEN), ...ELSEWHERE]
        .filter((name) => name !== 'get-quest-task')
        .map((name) => `${name}/index.ts`)
        .sort(),
    );
  });
});
