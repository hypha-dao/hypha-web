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

vi.mock('../queries', () => ({
  getSpaceQuestBySlug: vi.fn(async () => activeQuest),
}));
vi.mock('../drafts', () => ({
  getSpaceQuestDraft: vi.fn(),
  consumeSpaceQuestDraft: vi.fn(async () => ({ chatRoomId: null })),
}));
const linkQuestRoomIfNone = vi.hoisted(() =>
  vi.fn(async ({ roomId }: { roomId: string }) => ({
    linked: true,
    roomId,
  })),
);
vi.mock('../link-quest-room', () => ({
  linkQuestRoomIfNone,
  linkDocumentChatRoomIfNone: vi.fn(),
  replaceExpiredQuestRoomClaim: vi.fn(),
}));
vi.mock('../../../space/server/queries', () => ({
  findSpaceBySlug: vi.fn(async () => ({ id: 3, slug: 'alpha' })),
}));
vi.mock('../../../space/server/get-space-members-roster', () => ({
  computeSpaceMemberEntries: vi.fn(async () => ({ found: true, entries: [] })),
}));
import {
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
import { appOrigin, hyphaAssistantOrigin, type Origin } from '../../../origin';
import {
  schemaCreateSpaceQuest,
  schemaPatchSpaceQuest,
} from '../../validation';

const DRAFT_AT = '2026-12-12T08:00:00.000Z';

function draftRow(
  overrides: { updatedAt?: string; chatRoomId?: string | null } = {},
) {
  return {
    id: 12,
    chatRoomId: overrides.chatRoomId ?? '!draft:example.org',
    updatedAt: overrides.updatedAt ?? DRAFT_AT,
  };
}

function fromDraft() {
  return { draftId: 12, expectedUpdatedAt: DRAFT_AT };
}

/** Records every insert by table; selects return no rows. */
function captureDb() {
  const inserts: { table: unknown; values: Record<string, unknown> }[] = [];
  const ops: string[] = [];
  const db = {
    transaction: async (fn: (tx: never) => Promise<unknown>) => fn(db as never),
    select: () => ({
      from: () => ({ where: () => Promise.resolve([]) }),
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
    update: () => ({
      set: () => ({ where: () => Promise.resolve() }),
    }),
  };
  const rowsOf = (table: unknown) =>
    inserts.filter((entry) => entry.table === table).map((e) => e.values);
  return { db: db as never, rowsOf, ops };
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
    });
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
    members: [],
    proposalDocumentId: 44,
    spaceId: 3,
    chatRoomId: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSpaceQuestBySlug).mockResolvedValue(proposedLinked as never);
    vi.mocked(getSpaceQuestDraft).mockResolvedValue(draftRow() as never);
    vi.mocked(consumeSpaceQuestDraft).mockResolvedValue({ chatRoomId: null });
  });

  it('consumes the draft when the actor can see it and the version still matches', async () => {
    const { db } = captureDb();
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
      { db },
    );
    expect(consumeSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceId: 3, draftId: 12, expectedUpdatedAt: DRAFT_AT },
      { db },
    );
  });

  it('links without consuming when the actor cannot see the draft', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce(null);
    const { db } = captureDb();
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
      { db },
    );
    expect(consumeSpaceQuestDraft).not.toHaveBeenCalled();
  });

  it('keeps a newer draft and still links when consume reports a mismatch', async () => {
    vi.mocked(consumeSpaceQuestDraft).mockResolvedValueOnce(null);
    const { db } = captureDb();
    const patch = schemaPatchSpaceQuest.parse({
      proposalDocumentId: 44,
      ...fromDraft(),
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'alpha', questSlug: 'garden', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toMatchObject({ ok: true, draftConsumed: false });
    expect(consumeSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceId: 3, draftId: 12, expectedUpdatedAt: DRAFT_AT },
      { db },
    );
    expect(linkQuestRoomIfNone).not.toHaveBeenCalled();
  });

  it('copies a draft room that landed after create when consume succeeds', async () => {
    vi.mocked(consumeSpaceQuestDraft).mockResolvedValueOnce({
      chatRoomId: '!late:example.org',
    });
    const { db } = captureDb();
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
        roomId: '!late:example.org',
      },
      { db },
    );
  });
});
