import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
vi.mock('../../data-access/signal-discussions', () =>
  recorders(['findSignalRoom', 'findRoomBindings', 'selectMatrixAccountNames']),
);
vi.mock('../../data-access/person-matrix', () =>
  recorders(['openPersonMatrix', 'readPersonAttention']),
);
vi.mock('../../data-access/pipeline', () =>
  recorders(['readPipelineConfig', 'findDealsBySpaceId', 'findDealById']),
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
/** Not about a space. */
const NO_SPACE = [
  'get-me',
  'get-operation',
  'list-chats',
  'list-chat-messages',
];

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
