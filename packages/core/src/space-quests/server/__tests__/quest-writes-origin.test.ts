import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const activeQuest = {
  id: 4,
  slug: 'garden',
  status: 'active',
  leadPersonId: 7,
  leadName: 'Ada Lovelace',
  members: [],
};

const NEW_UID = vi.hoisted(() => 'quest_new-uid-sentinel');
vi.mock('../../quest-uid', () => ({ newQuestUid: () => NEW_UID }));
vi.mock('../queries', () => ({
  getSpaceQuestBySlug: vi.fn(async () => activeQuest),
}));
vi.mock('../drafts', () => ({
  getSpaceQuestDraft: vi.fn(),
  consumeSpaceQuestDraft: vi.fn(async () => ({ chatRoomId: null })),
}));
type CaptureRooms = { quest: string | null; document: string | null };
type CaptureDb = { rooms?: CaptureRooms };

const linkQuestRoomIfNone = vi.hoisted(() =>
  vi.fn(
    async ({ roomId }: { roomId: string }, { db }: { db?: CaptureDb } = {}) => {
      if (db?.rooms) db.rooms.quest = roomId;
      return { linked: true, roomId };
    },
  ),
);
const linkDocumentChatRoomIfNone = vi.hoisted(() =>
  vi.fn(
    async ({ roomId }: { roomId: string }, { db }: { db?: CaptureDb } = {}) => {
      if (db?.rooms) db.rooms.document = roomId;
      return { linked: true, roomId };
    },
  ),
);
const replaceQuestChatRoom = vi.hoisted(() =>
  vi.fn(
    async ({ roomId }: { roomId: string }, { db }: { db?: CaptureDb } = {}) => {
      if (db?.rooms) db.rooms.quest = roomId;
      return { roomId };
    },
  ),
);
const replaceDocumentChatRoom = vi.hoisted(() =>
  vi.fn(
    async ({ roomId }: { roomId: string }, { db }: { db?: CaptureDb } = {}) => {
      if (db?.rooms) db.rooms.document = roomId;
      return { roomId };
    },
  ),
);
const isEmptyLeftoverDiscussionRoom = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../link-quest-room', () => ({
  linkQuestRoomIfNone,
  linkDocumentChatRoomIfNone,
  replaceQuestChatRoom,
  replaceDocumentChatRoom,
  replaceExpiredQuestRoomClaim: vi.fn(),
}));
vi.mock('../empty-leftover-discussion-room', () => ({
  isEmptyLeftoverDiscussionRoom,
}));
vi.mock('../../markdown', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../markdown')>();
  return {
    ...actual,
    parseQuestProposalFromDescription: vi.fn(() => ({
      name: 'Garden',
      questSlug: 'garden',
    })),
    embeddedQuestProposalMatchesQuest: vi.fn(() => true),
  };
});
vi.mock('../../../space/server/queries', () => ({
  findSpaceShellBySlug: vi.fn(async () => ({ id: 3, slug: 'alpha' })),
}));
vi.mock('../../../space/server/get-space-members-roster', () => ({
  computeSpaceMemberEntries: vi.fn(async () => ({ found: true, entries: [] })),
}));
import {
  documents,
  spaceQuests,
  spaceQuestUpdates,
} from '@hypha-platform/storage-postgres';
import {
  createSpaceQuest,
  postSpaceQuestUpdate,
  updateSpaceQuest,
} from '../mutations';
import { consumeSpaceQuestDraft, getSpaceQuestDraft } from '../drafts';
import { getSpaceQuestBySlug } from '../queries';
import { computeSpaceMemberEntries } from '../../../space/server/get-space-members-roster';
import { appOrigin, hyphaAssistantOrigin, type Origin } from '../../../origin';
import {
  schemaCreateSpaceQuest,
  schemaPatchSpaceQuest,
} from '../../validation';

const DRAFT_UID = 'quest_01h455vb4pex5vsknk084sn02q';
const DRAFT_AT = '2026-12-12T08:00:00.000Z';

function draftRow(
  overrides: { updatedAt?: string; chatRoomId?: string | null } = {},
) {
  return {
    id: 12,
    uid: DRAFT_UID,
    chatRoomId:
      'chatRoomId' in overrides ? overrides.chatRoomId : '!draft:example.org',
    updatedAt: overrides.updatedAt ?? DRAFT_AT,
  };
}

function fromDraft() {
  return { draftId: 12, expectedUpdatedAt: DRAFT_AT };
}

/** Records every insert by table; selects return no rows unless configured. */
function captureDb({
  spaceQuestRows = [],
  documentRows = [],
  updateReturning,
  uidHolders = [],
}: {
  spaceQuestRows?: Record<string, unknown>[];
  documentRows?: Record<string, unknown>[];
  updateReturning?: Record<string, unknown>[] | null;
  /** Quests that already hold the draft's permanent id. */
  uidHolders?: { uid: string }[];
} = {}) {
  const inserts: { table: unknown; values: Record<string, unknown> }[] = [];
  const ops: string[] = [];
  const rooms: CaptureRooms = {
    quest:
      typeof spaceQuestRows[0]?.chatRoomId === 'string'
        ? spaceQuestRows[0].chatRoomId
        : null,
    document:
      typeof documentRows[0]?.chatRoomId === 'string'
        ? documentRows[0].chatRoomId
        : null,
  };
  const rowsFor = (table: unknown) => {
    if (table === documents) {
      return documentRows.map((row) => ({
        ...row,
        chatRoomId: rooms.document,
      }));
    }
    if (table === spaceQuests) {
      return spaceQuestRows.map((row, index) =>
        index === 0 ? { ...row, chatRoomId: rooms.quest } : row,
      );
    }
    return [];
  };
  const lockedRoomRow = (table: unknown, rows: Record<string, unknown>[]) => {
    if (rows.length > 0) return rows.slice(0, 1);
    if (table === spaceQuests) return [{ chatRoomId: rooms.quest }];
    if (table === documents) return [{ chatRoomId: rooms.document }];
    return [];
  };
  const db = {
    rooms,
    transaction: async (fn: (tx: never) => Promise<unknown>) => fn(db as never),
    select: (fields?: Record<string, unknown>) => ({
      from: (table: unknown) => ({
        where: () => {
          const rows =
            fields && Object.keys(fields).join() === 'uid'
              ? uidHolders
              : rowsFor(table);
          return Object.assign(Promise.resolve(rows), {
            limit: () => {
              const limited = rows.slice(0, 1);
              return Object.assign(Promise.resolve(limited), {
                for: async () => lockedRoomRow(table, rows),
              });
            },
          });
        },
      }),
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown> | Record<string, unknown>[]) => {
        if (table === spaceQuests) ops.push('insert-quest');
        if (table === spaceQuestUpdates) ops.push('insert-updates');
        for (const row of Array.isArray(values) ? values : [values]) {
          inserts.push({ table, values: row });
        }
        const first = Array.isArray(values) ? values[0] : values;
        return Object.assign(Promise.resolve(), {
          returning: async () => [
            { id: 4, slug: 'garden', status: 'proposed', ...first },
          ],
        });
      },
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => {
        if (
          table === spaceQuests &&
          Object.prototype.hasOwnProperty.call(values, 'sourceDraftUpdatedAt')
        ) {
          ops.push('update-source-draft-at');
        }
        return {
          where: () => ({
            returning: async () =>
              updateReturning === null ? [] : updateReturning ?? [{ id: 4 }],
          }),
        };
      },
    }),
  };
  const rowsOf = (table: unknown) =>
    inserts.filter((entry) => entry.table === table).map((e) => e.values);
  return { db: db as never, rowsOf, ops };
}

function proposedSourceDraftRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 4,
    slug: 'garden',
    status: 'proposed',
    sourceDraftId: 12,
    sourceDraftUpdatedAt: new Date(DRAFT_AT),
    creatorPersonId: 7,
    leadPersonId: 7,
    ...overrides,
  };
}

const actor = { id: 7, name: 'Ada Lovelace', avatarUrl: null };
const hostileKeys = {
  originKind: 'mcp_client',
  originClientId: 'evil',
  originClientLabel: 'Hypha',
  origin_kind: 'hypha_platform',
  viaAgent: true,
};

describe('quest writes carry the origin of the path, never one from input (#2724)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('createSpaceQuest writes the origin on the quest and its first update', async () => {
    const { db, rowsOf } = captureDb();
    const input = {
      ...schemaCreateSpaceQuest.parse({ name: 'Garden', leadPersonId: 7 }),
      ...hostileKeys,
    } as never;

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    const [quest] = rowsOf(spaceQuests);
    const [update] = rowsOf(spaceQuestUpdates);
    for (const row of [quest, update]) {
      expect(row).toMatchObject({
        originKind: 'app',
        originClientId: null,
        originClientLabel: null,
      });
      expect(row).not.toHaveProperty('origin_kind');
      expect(row).not.toHaveProperty('viaAgent');
    }
  });

  it('postSpaceQuestUpdate writes the origin it is given', async () => {
    const { db, rowsOf } = captureDb();
    const result = await postSpaceQuestUpdate(
      {
        spaceSlug: 'alpha',
        questSlug: 'garden',
        input: {
          text: 'Dug the first bed',
          links: [],
          ...hostileKeys,
        } as never,
        actor,
      },
      { db, origin: hyphaAssistantOrigin() },
    );

    expect(result.ok).toBe(true);
    const [update] = rowsOf(spaceQuestUpdates);
    expect(update).toMatchObject({
      originKind: 'hypha_assistant',
      originClientId: null,
      originClientLabel: null,
    });
    expect(update).not.toHaveProperty('viaAgent');
  });

  it('refuses to write without a valid origin', async () => {
    const { db, rowsOf } = captureDb();
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 7,
    });
    await expect(
      createSpaceQuest(
        { spaceSlug: 'alpha', input, actor },
        { db, origin: undefined as never },
      ),
    ).rejects.toThrow(/origin is required/);
    const forged = {
      kind: 'app',
      clientId: 'x',
      clientLabel: null,
    } as unknown as Origin;
    await expect(
      postSpaceQuestUpdate(
        {
          spaceSlug: 'alpha',
          questSlug: 'garden',
          input: { text: 'x', links: [] },
          actor,
        },
        { db, origin: forged },
      ),
    ).rejects.toThrow(/carries no client/);
    expect(rowsOf(spaceQuests)).toEqual([]);
    expect(rowsOf(spaceQuestUpdates)).toEqual([]);
  });
});

describe('createSpaceQuest carries the draft discussion room', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(consumeSpaceQuestDraft).mockResolvedValue({ chatRoomId: null });
  });

  it('copies the draft Matrix room onto the proposed quest without consuming it', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(draftRow() as never);
    const { db, rowsOf } = captureDb();
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 7,
      ...fromDraft(),
    });

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    expect(getSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', draftId: 12, viewerPersonId: 7 },
      { db, forUpdate: true },
    );
    expect(rowsOf(spaceQuests)[0]).toMatchObject({
      chatRoomId: '!draft:example.org',
      status: 'proposed',
      sourceDraftId: 12,
    });
    expect(
      (rowsOf(spaceQuests)[0]?.sourceDraftUpdatedAt as Date).toISOString(),
    ).toBe(DRAFT_AT);
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
  });

  it('returns conflict and does not create a quest from a stale draft version', async () => {
    const latest = draftRow({ updatedAt: '2026-12-12T09:00:00.000Z' });
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(latest as never);
    const { db, rowsOf, ops } = captureDb();
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 7,
      ...fromDraft(),
    });

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toEqual({
      ok: false,
      error: 'conflict',
      draft: latest,
    });
    expect(getSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', draftId: 12, viewerPersonId: 7 },
      { db, forUpdate: true },
    );
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
    expect(ops).not.toContain('insert-quest');
    expect(rowsOf(spaceQuests)).toEqual([]);
  });

  it('409s when a save lands after the publisher snapshot, before insert', async () => {
    const latest = draftRow({ updatedAt: '2026-12-12T09:00:00.000Z' });
    const { db, rowsOf, ops } = captureDb();
    vi.mocked(getSpaceQuestDraft).mockImplementation(
      async (_args, cfg?: { forUpdate?: boolean }) =>
        cfg?.forUpdate ? latest : draftRow(),
    );
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 7,
      ...fromDraft(),
    });

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toEqual({
      ok: false,
      error: 'conflict',
      draft: latest,
    });
    expect(getSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', draftId: 12, viewerPersonId: 7 },
      { db, forUpdate: true },
    );
    expect(ops).not.toContain('insert-quest');
    expect(rowsOf(spaceQuests)).toEqual([]);
  });

  it('creates a proposed quest without a room when there is no draft chat', async () => {
    const { db, rowsOf } = captureDb();
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 7,
    });

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    expect(getSpaceQuestDraft).not.toHaveBeenCalled();
    expect(rowsOf(spaceQuests)[0]?.chatRoomId).toBeNull();
  });

  it('does not create a quest from another member unshared draftId', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(null);
    const { db, rowsOf } = captureDb();
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 9,
      ...fromDraft(),
    });

    const result = await createSpaceQuest(
      {
        spaceSlug: 'alpha',
        input,
        actor: { id: 9, name: 'Other', avatarUrl: null },
      },
      { db, origin: appOrigin() },
    );

    expect(result).toEqual({ ok: false, error: 'not_found' });
    expect(getSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', draftId: 12, viewerPersonId: 9 },
      { db, forUpdate: true },
    );
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
    expect(rowsOf(spaceQuests)).toEqual([]);
  });

  it('carries the draft room when a collaborator publishes, without consuming', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValue(draftRow() as never);
    const { db, rowsOf } = captureDb();
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 8,
      ...fromDraft(),
    });

    const result = await createSpaceQuest(
      {
        spaceSlug: 'alpha',
        input,
        actor: { id: 8, name: 'Grace Hopper', avatarUrl: null },
      },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    expect(getSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', draftId: 12, viewerPersonId: 8 },
      { db, forUpdate: true },
    );
    expect(rowsOf(spaceQuests)[0]).toMatchObject({
      chatRoomId: '!draft:example.org',
      status: 'proposed',
    });
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
  });

  it('does not consume the draft when the selected lead publishes', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValue(draftRow() as never);
    const { db, rowsOf } = captureDb();
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 8,
      ...fromDraft(),
    });

    const result = await createSpaceQuest(
      {
        spaceSlug: 'alpha',
        input,
        actor: { id: 8, name: 'Grok Test', avatarUrl: null },
      },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    expect(rowsOf(spaceQuests)).toHaveLength(1);
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
  });
});

describe('updateSpaceQuest consumes the source draft once the proposal is linked', () => {
  const proposedLinked = {
    id: 4,
    slug: 'garden',
    status: 'proposed',
    creatorPersonId: 7,
    leadPersonId: 7,
    leadName: 'Ada Lovelace',
    name: 'Garden',
    goal: '',
    scopeIn: [],
    scopeOut: [],
    scopeInMarkdown: '',
    scopeOutMarkdown: '',
    successCriteria: '',
    rewards: [],
    targetDate: null,
    members: [
      {
        personId: 7,
        memberName: 'Ada Lovelace',
        roleLabel: 'Lead',
        responsibilities: [],
      },
    ],
    proposalDocumentId: 44,
    proposalSlug: 'garden-proposal',
    spaceId: 3,
    chatRoomId: null,
    sourceDraftId: 12,
    sourceDraftUpdatedAt: DRAFT_AT,
  };
  const votingDocument = {
    id: 44,
    spaceId: 3,
    label: 'Quest',
    creatorId: 7,
    description: 'quest',
    status: 'onVoting',
    chatRoomId: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    isEmptyLeftoverDiscussionRoom.mockResolvedValue(true);
    vi.mocked(getSpaceQuestBySlug).mockResolvedValue(proposedLinked as never);
    vi.mocked(getSpaceQuestDraft).mockResolvedValue(draftRow() as never);
    vi.mocked(consumeSpaceQuestDraft).mockResolvedValue({ chatRoomId: null });
  });

  it('consumes the draft when the actor can see it and the version still matches', async () => {
    const { db } = captureDb({ documentRows: [votingDocument] });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: true });
    expect(getSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', draftId: 12, viewerPersonId: 7 },
      { db, forUpdate: true },
    );
    expect(consumeSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceId: 3, draftId: 12, expectedUpdatedAt: DRAFT_AT },
      { db },
    );
  });

  it('links without consuming when the actor cannot see the draft', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(null);
    const { db } = captureDb({ documentRows: [votingDocument] });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: false });
    expect(getSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', draftId: 12, viewerPersonId: 7 },
      { db, forUpdate: true },
    );
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
  });

  it('does not consume a visible draft that did not produce this quest', async () => {
    const { db } = captureDb({ documentRows: [votingDocument] });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      draftId: 99,
      expectedUpdatedAt: DRAFT_AT,
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: false });
    expect(getSpaceQuestDraft).not.toHaveBeenCalled();
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
  });

  it('consumes the revision stored at create, not a newer client expectedUpdatedAt', async () => {
    const { db } = captureDb({ documentRows: [votingDocument] });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      draftId: 12,
      expectedUpdatedAt: '2026-12-12T09:00:00.000Z',
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: true });
    expect(consumeSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceId: 3, draftId: 12, expectedUpdatedAt: DRAFT_AT },
      { db },
    );
  });

  it('keeps a newer draft and still links when consume reports a mismatch', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(
      draftRow({ updatedAt: '2026-12-12T09:00:00.000Z' }) as never,
    );
    const { db } = captureDb({ documentRows: [votingDocument] });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: false });
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
    expect(linkQuestRoomIfNone).toHaveBeenCalledWith(
      {
        questId: 4,
        spaceId: 3,
        roomId: '!draft:example.org',
      },
      { db },
    );
  });

  it('copies a draft room onto the quest and the proposal when neither has one', async () => {
    const { db } = captureDb({ documentRows: [votingDocument] });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: true });
    expect(linkQuestRoomIfNone).toHaveBeenCalledWith(
      {
        questId: 4,
        spaceId: 3,
        roomId: '!draft:example.org',
      },
      { db },
    );
    expect(linkDocumentChatRoomIfNone).toHaveBeenCalledWith(
      { documentId: 44, roomId: '!draft:example.org' },
      { db },
    );
  });

  it('replaces a leftover proposal room with the draft room so the thread is reused', async () => {
    const { db } = captureDb({
      documentRows: [
        { ...votingDocument, chatRoomId: '!proposal:example.org' },
      ],
    });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: true });
    expect(linkQuestRoomIfNone).toHaveBeenCalledWith(
      {
        questId: 4,
        spaceId: 3,
        roomId: '!draft:example.org',
      },
      { db },
    );
    expect(replaceDocumentChatRoom).toHaveBeenCalledWith(
      { documentId: 44, roomId: '!draft:example.org' },
      { db },
    );
  });

  it('copies a leftover proposal room onto the quest when the draft has no room', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValue(
      draftRow({ chatRoomId: null }) as never,
    );
    const { db } = captureDb({
      documentRows: [
        { ...votingDocument, chatRoomId: '!proposal:example.org' },
      ],
    });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: true });
    expect(linkQuestRoomIfNone).toHaveBeenCalledWith(
      {
        questId: 4,
        spaceId: 3,
        roomId: '!proposal:example.org',
      },
      { db },
    );
    expect(replaceDocumentChatRoom).not.toHaveBeenCalled();
  });

  it('keeps the draft when attaching its room fails', async () => {
    linkQuestRoomIfNone.mockRejectedValueOnce(new Error('room write failed'));
    const { db } = captureDb({ documentRows: [votingDocument] });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: false });
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
  });

  it('keeps the draft when a concurrent room write wins the quest handoff', async () => {
    linkQuestRoomIfNone.mockResolvedValueOnce({
      linked: false,
      roomId: '!quest:example.org',
    });
    const { db } = captureDb({ documentRows: [votingDocument] });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: false });
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
  });

  it('keeps the draft when the proposal room link is not confirmed', async () => {
    linkDocumentChatRoomIfNone.mockResolvedValueOnce({
      linked: false,
      roomId: '!other:example.org',
    });
    const { db } = captureDb({ documentRows: [votingDocument] });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: false });
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
  });

  it('replaces mismatched leftover rooms with the draft room and consumes', async () => {
    const { db } = captureDb({
      spaceQuestRows: [{ id: 4, chatRoomId: '!quest:example.org' }],
      documentRows: [
        { ...votingDocument, chatRoomId: '!proposal:example.org' },
      ],
    });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: true });
    expect(replaceQuestChatRoom).toHaveBeenCalledWith(
      {
        questId: 4,
        spaceId: 3,
        roomId: '!draft:example.org',
      },
      { db },
    );
    expect(replaceDocumentChatRoom).toHaveBeenCalledWith(
      { documentId: 44, roomId: '!draft:example.org' },
      { db },
    );
    expect(consumeSpaceQuestDraft).toHaveBeenCalled();
  });

  it('keeps the draft when a stored room is non-empty and differs from the draft room', async () => {
    isEmptyLeftoverDiscussionRoom.mockResolvedValue(false);
    const { db } = captureDb({
      spaceQuestRows: [{ id: 4, chatRoomId: '!quest:example.org' }],
      documentRows: [
        { ...votingDocument, chatRoomId: '!proposal:example.org' },
      ],
    });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: false });
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
    expect(replaceQuestChatRoom).not.toHaveBeenCalled();
    expect(replaceDocumentChatRoom).not.toHaveBeenCalled();
  });

  it('keeps the draft when it has no room and the quest and proposal rooms differ', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValue(
      draftRow({ chatRoomId: null }) as never,
    );
    const { db } = captureDb({
      spaceQuestRows: [{ id: 4, chatRoomId: '!quest:example.org' }],
      documentRows: [
        { ...votingDocument, chatRoomId: '!proposal:example.org' },
      ],
    });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: false });
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
  });

  it('returns the existing proposed quest for the same draft version instead of inserting', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(draftRow() as never);
    vi.mocked(getSpaceQuestBySlug).mockResolvedValue({
      ...proposedLinked,
      proposalDocumentId: null,
    } as never);
    const { db, ops, rowsOf } = captureDb({
      spaceQuestRows: [proposedSourceDraftRow()],
    });
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 7,
      ...fromDraft(),
    });

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    expect(ops).not.toContain('insert-quest');
    expect(ops).not.toContain('update-source-draft-at');
    expect(rowsOf(spaceQuests)).toEqual([]);
    expect(getSpaceQuestBySlug).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', questSlug: 'garden' },
      { db },
    );
  });

  it('resumes the existing proposed quest when the draft version advanced after POST 201', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(
      draftRow({ updatedAt: '2026-12-12T09:00:00.000Z' }) as never,
    );
    vi.mocked(getSpaceQuestBySlug).mockResolvedValue({
      ...proposedLinked,
      proposalDocumentId: null,
    } as never);
    const { db, ops } = captureDb({
      spaceQuestRows: [proposedSourceDraftRow()],
    });
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 7,
      draftId: 12,
      expectedUpdatedAt: '2026-12-12T09:00:00.000Z',
    });

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    expect(ops).not.toContain('insert-quest');
    expect(ops).not.toContain('update-source-draft-at');
    if (result.ok && 'quest' in result) {
      expect(result.quest.slug).toBe('garden');
      expect(result.quest.chatRoomId).toBe('!draft:example.org');
    }
  });

  it('links an unlinked proposal document when a different lead resumes', async () => {
    const otherLead = { id: 9, name: 'Other Lead', avatarUrl: null };
    vi.mocked(getSpaceQuestBySlug).mockResolvedValue({
      ...proposedLinked,
      creatorPersonId: 7,
      leadPersonId: 9,
      leadName: 'Other Lead',
      members: [
        {
          personId: 9,
          memberName: 'Other Lead',
          roleLabel: 'Lead',
          responsibilities: [],
        },
      ],
      proposalDocumentId: null,
      proposalSlug: null,
    } as never);
    const { db } = captureDb({
      documentRows: [{ ...votingDocument, creatorId: 7 }],
    });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      {
        spaceSlug: 'alpha',
        questSlug: 'garden',
        patch,
        actor: otherLead,
      },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    expect(consumeSpaceQuestDraft).toHaveBeenCalled();
  });

  it('refuses to link another user’s matching Quest document when the quest has no source draft', async () => {
    const otherLead = { id: 9, name: 'Other Lead', avatarUrl: null };
    vi.mocked(getSpaceQuestBySlug).mockResolvedValue({
      ...proposedLinked,
      creatorPersonId: 7,
      leadPersonId: 9,
      leadName: 'Other Lead',
      members: [
        {
          personId: 9,
          memberName: 'Other Lead',
          roleLabel: 'Lead',
          responsibilities: [],
        },
      ],
      proposalDocumentId: null,
      proposalSlug: null,
      sourceDraftId: null,
      sourceDraftUpdatedAt: null,
    } as never);
    const { db } = captureDb({
      documentRows: [{ ...votingDocument, creatorId: 7 }],
    });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
    });

    const result = await updateSpaceQuest(
      {
        spaceSlug: 'alpha',
        questSlug: 'garden',
        patch,
        actor: otherLead,
      },
      { db, origin: appOrigin() },
    );

    expect(result).toEqual({ ok: false, error: 'invalid_input' });
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
  });

  it('treats a 0-row link UPDATE as a retry when this document is already linked', async () => {
    const unlinked = { ...proposedLinked, proposalDocumentId: null };
    vi.mocked(getSpaceQuestBySlug)
      .mockResolvedValueOnce(unlinked as never)
      .mockResolvedValue(proposedLinked as never);
    const { db } = captureDb({
      documentRows: [votingDocument],
      updateReturning: null,
    });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: true });
    expect(consumeSpaceQuestDraft).toHaveBeenCalled();
  });

  it('rejects a 0-row link UPDATE when another document won the race', async () => {
    const unlinked = { ...proposedLinked, proposalDocumentId: null };
    vi.mocked(getSpaceQuestBySlug)
      .mockResolvedValueOnce(unlinked as never)
      .mockResolvedValueOnce({
        ...proposedLinked,
        proposalDocumentId: 99,
      } as never);
    const { db } = captureDb({
      documentRows: [votingDocument],
      updateReturning: null,
    });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toEqual({ ok: false, error: 'invalid_input' });
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
    expect(linkQuestRoomIfNone).not.toHaveBeenCalled();
    expect(linkDocumentChatRoomIfNone).not.toHaveBeenCalled();
  });

  it('copies the quest room onto the proposal when consume is skipped', async () => {
    const { db } = captureDb({
      spaceQuestRows: [{ id: 4, chatRoomId: '!quest:example.org' }],
      documentRows: [votingDocument],
    });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: false });
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
    expect(linkDocumentChatRoomIfNone).toHaveBeenCalledWith(
      { documentId: 44, roomId: '!quest:example.org' },
      { db },
    );
  });

  it('copies rooms when the source draft revision has changed', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(
      draftRow({ updatedAt: '2026-12-12T09:00:00.000Z' }) as never,
    );
    const { db } = captureDb({
      spaceQuestRows: [{ id: 4, chatRoomId: '!quest:example.org' }],
      documentRows: [votingDocument],
    });
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: false });
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
    expect(replaceQuestChatRoom).toHaveBeenCalledWith(
      {
        questId: 4,
        spaceId: 3,
        roomId: '!draft:example.org',
      },
      { db },
    );
    expect(linkDocumentChatRoomIfNone).toHaveBeenCalledWith(
      { documentId: 44, roomId: '!draft:example.org' },
      { db },
    );
  });

  it('refuses to reuse a quest whose stored terms differ from the submit', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(draftRow() as never);
    vi.mocked(getSpaceQuestBySlug).mockResolvedValue({
      ...proposedLinked,
      proposalDocumentId: null,
      goal: 'old-goal-sentinel',
    } as never);
    const { db, ops } = captureDb({
      spaceQuestRows: [proposedSourceDraftRow()],
    });
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      goal: 'new-goal-sentinel',
      leadPersonId: 7,
      ...fromDraft(),
    });

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toEqual({ ok: false, error: 'terms_mismatch' });
    expect(ops).not.toContain('insert-quest');
  });

  it('refuses to reuse a quest whose stored milestone differs from the submit', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(draftRow() as never);
    vi.mocked(getSpaceQuestBySlug).mockResolvedValue({
      ...proposedLinked,
      proposalDocumentId: null,
      milestones: [
        {
          id: 11,
          order: 1,
          name: 'old-milestone-sentinel',
          description: '',
          dueDate: null,
          ownerName: null,
        },
      ],
      deliverables: [],
      tasks: [],
    } as never);
    const { db, ops } = captureDb({
      spaceQuestRows: [proposedSourceDraftRow()],
    });
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 7,
      milestones: [{ name: 'new-milestone-sentinel' }],
      ...fromDraft(),
    });

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toEqual({ ok: false, error: 'terms_mismatch' });
    expect(ops).not.toContain('insert-quest');
  });

  it('returns the linked proposal on a reused quest so the editor can resume', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(draftRow() as never);
    vi.mocked(getSpaceQuestBySlug).mockResolvedValue({
      ...proposedLinked,
      proposalDocumentId: 44,
      proposalSlug: 'garden-proposal',
    } as never);
    const { db, ops } = captureDb({
      spaceQuestRows: [proposedSourceDraftRow({ proposalDocumentId: 44 })],
    });
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 7,
      ...fromDraft(),
    });

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    if (result.ok && 'quest' in result) {
      expect(result.quest.proposalDocumentId).toBe(44);
      expect(result.quest.proposalSlug).toBe('garden-proposal');
    }
    expect(ops).not.toContain('insert-quest');
  });

  it('resumes an unlinked proposal document instead of creating another', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(draftRow() as never);
    vi.mocked(getSpaceQuestBySlug).mockResolvedValue({
      ...proposedLinked,
      proposalDocumentId: null,
      proposalSlug: null,
    } as never);
    const { db, ops } = captureDb({
      spaceQuestRows: [proposedSourceDraftRow()],
      documentRows: [
        {
          id: 987_654_321,
          slug: 'garden-proposal-orphan',
          description: 'quest',
          creatorId: 7,
          label: 'Quest',
          spaceId: 3,
        },
      ],
    });
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 7,
      ...fromDraft(),
    });

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    if (result.ok && 'quest' in result) {
      expect(result.quest.proposalDocumentId).toBe(987_654_321);
      expect(result.quest.proposalSlug).toBe('garden-proposal-orphan');
    }
    expect(ops).not.toContain('insert-quest');
  });

  it('resumes an unlinked proposal document for a different lead', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(draftRow() as never);
    vi.mocked(getSpaceQuestBySlug).mockResolvedValue({
      ...proposedLinked,
      leadPersonId: 9,
      leadName: 'Other Lead',
      members: [
        {
          personId: 9,
          memberName: 'Other Lead',
          roleLabel: 'Lead',
          responsibilities: [],
        },
      ],
      proposalDocumentId: null,
      proposalSlug: null,
    } as never);
    const { db, ops } = captureDb({
      spaceQuestRows: [proposedSourceDraftRow({ leadPersonId: 9 })],
      documentRows: [
        {
          id: 987_654_321,
          slug: 'garden-proposal-orphan',
          description: 'quest',
          creatorId: 7,
          label: 'Quest',
          spaceId: 3,
        },
      ],
    });
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 9,
      ...fromDraft(),
    });

    const result = await createSpaceQuest(
      {
        spaceSlug: 'alpha',
        input,
        actor: { id: 9, name: 'Other Lead', avatarUrl: null },
      },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    if (result.ok && 'quest' in result) {
      expect(result.quest.proposalDocumentId).toBe(987_654_321);
      expect(result.quest.proposalSlug).toBe('garden-proposal-orphan');
    }
    expect(ops).not.toContain('insert-quest');
  });

  it('refuses to resume another user’s proposed quest when a collaborator posts the same draft', async () => {
    const collaborator = { id: 42, name: 'Collaborator', avatarUrl: null };
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(draftRow() as never);
    vi.mocked(computeSpaceMemberEntries).mockResolvedValueOnce({
      found: true,
      entries: [{ member_kind: 'person', person: { id: 7 } }],
    } as never);
    const { db, ops } = captureDb({
      spaceQuestRows: [proposedSourceDraftRow()],
    });
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 7,
      ...fromDraft(),
    });

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor: collaborator },
      { db, origin: appOrigin() },
    );

    expect(result).toEqual({ ok: false, error: 'forbidden' });
    expect(ops).not.toContain('insert-quest');
    expect(ops).not.toContain('update-source-draft-at');
  });
});

describe('createSpaceQuest gives the quest its permanent id (#3167)', () => {
  const create = (
    capture: ReturnType<typeof captureDb>,
    draft: Record<string, unknown> = {},
  ) =>
    createSpaceQuest(
      {
        spaceSlug: 'alpha',
        input: {
          ...schemaCreateSpaceQuest.parse({
            name: 'Garden',
            leadPersonId: 7,
            ...draft,
          }),
          uid: 'quest_from-input-sentinel',
        } as never,
        actor,
      },
      { db: capture.db, origin: appOrigin() },
    );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('a quest created without a draft gets its own id, never one from input', async () => {
    const capture = captureDb();
    expect((await create(capture)).ok).toBe(true);
    expect(capture.rowsOf(spaceQuests)[0]?.uid).toBe(NEW_UID);
  });

  it('a quest created from a draft takes the id of the draft', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(draftRow() as never);
    const capture = captureDb();
    expect((await create(capture, fromDraft())).ok).toBe(true);
    expect(capture.rowsOf(spaceQuests)[0]?.uid).toBe(DRAFT_UID);
  });

  it('a draft published again as another quest gives it a new id', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(draftRow() as never);
    const capture = captureDb({ uidHolders: [{ uid: DRAFT_UID }] });
    expect((await create(capture, fromDraft())).ok).toBe(true);
    const [quest] = capture.rowsOf(spaceQuests);
    expect(quest?.uid).toBe(NEW_UID);
    expect(quest?.sourceDraftId).toBe(12);
  });
});
