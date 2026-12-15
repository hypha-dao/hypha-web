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
import { createSpaceQuest, postSpaceQuestUpdate } from '../mutations';
import { getSpaceQuestDraft } from '../drafts';
import { appOrigin, hyphaAssistantOrigin, type Origin } from '../../../origin';
import { schemaCreateSpaceQuest } from '../../validation';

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
  });

  it('copies the draft Matrix room onto the proposed quest', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValueOnce({
      id: 12,
      chatRoomId: '!draft:example.org',
    } as never);
    const { db, rowsOf } = captureDb();
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 7,
      draftId: 12,
    });

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    expect(getSpaceQuestDraft).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', draftId: 12, viewerPersonId: 7 },
      { db },
    );
    expect(rowsOf(spaceQuests)[0]).toMatchObject({
      chatRoomId: '!draft:example.org',
      status: 'proposed',
    });
  });

  it('links a draft room opened after the first read, without blocking on Matrix', async () => {
    const { db, ops } = captureDb();
    vi.mocked(getSpaceQuestDraft).mockImplementation(async () => {
      ops.push('read-draft');
      if (ops.filter((op) => op === 'read-draft').length === 1) {
        return { id: 12, chatRoomId: null } as never;
      }
      return { id: 12, chatRoomId: '!late:example.org' } as never;
    });
    linkQuestRoomIfNone.mockImplementation(async ({ roomId }) => {
      ops.push('link-room');
      return { linked: true, roomId };
    });
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 7,
      draftId: 12,
    });

    const result = await createSpaceQuest(
      { spaceSlug: 'alpha', input, actor },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    expect(getSpaceQuestDraft).toHaveBeenCalledTimes(2);
    const secondRead = ops.lastIndexOf('read-draft');
    expect(ops.indexOf('insert-quest')).toBeGreaterThan(-1);
    expect(ops.indexOf('insert-updates')).toBeGreaterThan(-1);
    expect(secondRead).toBeGreaterThan(ops.indexOf('insert-updates'));
    expect(ops.indexOf('link-room')).toBeGreaterThan(secondRead);
    expect(linkQuestRoomIfNone).toHaveBeenCalledWith(
      { questId: 4, spaceId: 3, roomId: '!late:example.org' },
      { db },
    );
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
      draftId: 12,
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
      { db },
    );
    expect(rowsOf(spaceQuests)).toEqual([]);
  });

  it('carries the draft room when a collaborator publishes', async () => {
    vi.mocked(getSpaceQuestDraft).mockResolvedValue({
      id: 12,
      chatRoomId: '!draft:example.org',
    } as never);
    const { db, rowsOf } = captureDb();
    const input = schemaCreateSpaceQuest.parse({
      name: 'Garden',
      leadPersonId: 8,
      draftId: 12,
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
      { db },
    );
    expect(rowsOf(spaceQuests)[0]).toMatchObject({
      chatRoomId: '!draft:example.org',
      status: 'proposed',
    });
  });
});
