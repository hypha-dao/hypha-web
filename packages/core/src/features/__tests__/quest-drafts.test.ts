import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_request: unknown, ...a: unknown[]) =>
    findSpace(...a),
}));
const decideRead = vi.fn();
vi.mock('../../access/policy', () => ({
  decideSpaceAccess: (...a: unknown[]) => decideRead(...a),
}));
const decideWrite = vi.fn();
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: (...a: unknown[]) => decideWrite(...a),
}));
const listDrafts = vi.fn();
const getDraft = vi.fn();
const saveDraft = vi.fn();
const deleteDraft = vi.fn();
vi.mock('../../data-access/quests', () => ({
  listSpaceQuestDraftsForViewer: (_r: unknown, ...a: unknown[]) =>
    listDrafts(...a),
  getSpaceQuestDraftForViewer: (_r: unknown, ...a: unknown[]) => getDraft(...a),
  saveSpaceQuestDraftRecord: (...a: unknown[]) => saveDraft(...a),
  deleteSpaceQuestDraftRecord: (...a: unknown[]) => deleteDraft(...a),
}));
const findPeople = vi.fn();
vi.mock('../../data-access/members', () => ({
  findPeopleByIds: (_r: unknown, ...a: unknown[]) => findPeople(...a),
}));
const workflow = vi.fn();
vi.mock('../../data-access/signals', () => ({
  readSignalWorkflowConfig: (_r: unknown, ...a: unknown[]) => workflow(...a),
}));
const resolveHandles = vi.fn();
vi.mock('../mention-people', () => ({
  visibleHandle: (slug: string) => slug.trim().toLowerCase(),
  resolveHandlesToPeople: (...a: unknown[]) => resolveHandles(...a),
}));

import { listQuestDrafts } from '../list-quest-drafts';
import { getQuestDraft } from '../get-quest-draft';
import { updateQuestDraft } from '../update-quest-draft';
import { deleteQuestDraft } from '../delete-quest-draft';
import { mcpClientOrigin } from '../../origin';

const CLIENT = 'https://client.example/meta.json';
const ORIGIN = mcpClientOrigin({ clientId: CLIENT, clientName: 'Example AI' });
const caller = {
  kind: 'user',
  person: { id: 7, name: 'Ada', surname: 'Lovelace' },
  address: '0x1',
  via: {
    clientId: CLIENT,
    scopes: ['spaces:read', 'quests:write'],
    spaceGrants: null,
    clientName: 'Example AI',
  },
};
const readCtx = { actor: caller, channelId: 'test-channel' };
const writeCtx = {
  actor: caller,
  channelId: 'test-channel',
  origin: ORIGIN,
};
const take = vi.fn();
const writeDeps = () => ({ rateLimiter: { take } });

const storedPayload = {
  draft: {
    name: 'Clean water',
    goal: 'Every home has clean water.',
    scopeIn: ['Survey', 'Install'],
    scopeOut: [],
    scopeInMarkdown: '1. Survey\n2. Install',
    scopeOutMarkdown: '',
    successCriteria: '',
    rewards: [],
    milestones: [
      {
        id: 99,
        name: 'Survey',
        description: '',
        dueDate: '2027-01-15',
        ownerPersonId: 8,
        ownerName: 'Ana Wells',
        status: 'not_started' as const,
        insertedNew: true,
      },
    ],
    leadName: 'Ana Wells',
    selectedLeadPersonId: 8,
    members: [
      {
        id: 11,
        personId: 9,
        memberName: 'Bob Rivers',
        memberAvatarUrl: 'https://example.org/bob.png',
        roleLabel: 'Engineer',
        responsibilities: [],
      },
    ],
    targetDate: '2027-03-01',
    domain: 'general',
    deliverables: [],
  },
  messages: [
    {
      id: 'm1',
      role: 'user' as const,
      text: 'keep this helper thread',
      timestamp: '2026-01-01T00:00:00.000Z',
    },
  ],
  step: 4,
  pending: null,
};

const record = {
  id: 42,
  uid: 'quest_01h455vb4pex5vsknk084sn02q',
  name: 'Clean water',
  updatedAt: '2026-12-01T00:00:00.000Z',
  authorPersonId: 7,
  authorName: 'Ada Lovelace',
  chatRoomId: null,
  payload: storedPayload,
};

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decideRead.mockResolvedValue({ outcome: 'full' });
  decideWrite.mockResolvedValue({ ok: true });
  take.mockResolvedValue({ ok: true });
  listDrafts.mockResolvedValue([
    {
      id: 42,
      uid: 'quest_01h455vb4pex5vsknk084sn02q',
      name: 'Clean water',
      updatedAt: '2026-12-01T00:00:00.000Z',
      authorPersonId: 7,
      authorName: 'Ada Lovelace',
      chatRoomId: '!room',
    },
  ]);
  getDraft.mockResolvedValue(record);
  saveDraft.mockResolvedValue({
    ok: true,
    draft: { ...record, updatedAt: '2026-12-01T00:00:01.000Z' },
  });
  deleteDraft.mockResolvedValue({ ok: true });
  findPeople.mockResolvedValue([
    {
      id: 8,
      address: '0x8',
      slug: 'ana',
      name: 'Ana',
      surname: 'Wells',
      nickname: null,
    },
    {
      id: 9,
      address: '0x9',
      slug: 'bob',
      name: 'Bob',
      surname: 'Rivers',
      nickname: null,
    },
  ]);
  workflow.mockResolvedValue({
    boards: [
      { slug: 'general', name: 'General', position: 0, archived: false },
    ],
    statuses: [],
  });
  resolveHandles.mockImplementation(
    async (_ctx: unknown, args: { slugs: string[] }) => {
      const people = [];
      const seen = new Set<string>();
      for (const slug of args.slugs) {
        const key = slug.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') || slug;
        if (seen.has(key)) continue;
        seen.add(key);
        if (key === 'ana') {
          people.push({
            id: 8,
            slug: 'ana',
            name: 'Ana',
            surname: 'Wells',
          });
        } else if (key === 'bob') {
          people.push({
            id: 9,
            slug: 'bob',
            name: 'Bob',
            surname: 'Rivers',
          });
        }
      }
      return { ok: true, people };
    },
  );
});

describe('listQuestDrafts', () => {
  it('returns the drafts this person may see, without person ids', async () => {
    const r = await listQuestDrafts({ spaceSlug: 'alpha' }, readCtx as never);
    expect(r).toMatchObject({
      ok: true,
      data: {
        items: [
          {
            id: 42,
            uid: 'quest_01h455vb4pex5vsknk084sn02q',
            spaceSlug: 'alpha',
            title: 'Clean water',
            authorName: 'Ada Lovelace',
            viewer: { isAuthor: true },
          },
        ],
      },
    });
    expect(JSON.stringify(r)).not.toContain('authorPersonId');
    expect(JSON.stringify(r)).not.toContain('!room');
  });

  it('needs a signed-in user', async () => {
    expect(
      await listQuestDrafts({ spaceSlug: 'alpha' }, {
        actor: { kind: 'guest' },
      } as never),
    ).toMatchObject({ ok: false, code: 'unauthenticated' });
  });
});

describe('getQuestDraft', () => {
  it('returns people by handle, never person id', async () => {
    const r = await getQuestDraft(
      { spaceSlug: 'alpha', draftId: 42 },
      readCtx as never,
    );
    expect(r).toMatchObject({
      ok: true,
      data: {
        id: 42,
        uid: 'quest_01h455vb4pex5vsknk084sn02q',
        title: 'Clean water',
        board: 'general',
        lead: { handle: 'ana', name: 'Ana Wells' },
        members: [
          {
            handle: 'bob',
            name: 'Bob Rivers',
            roleLabel: 'Engineer',
          },
        ],
        milestones: [
          expect.objectContaining({
            name: 'Survey',
            owner: { handle: 'ana', name: 'Ana Wells' },
          }),
        ],
        viewer: { isAuthor: true },
      },
    });
    expect(JSON.stringify(r)).not.toMatch(/personId|selectedLead/);
  });

  it('not found when the draft is missing or not visible', async () => {
    getDraft.mockResolvedValue(null);
    expect(
      await getQuestDraft(
        { spaceSlug: 'alpha', draftId: 99 },
        readCtx as never,
      ),
    ).toMatchObject({ ok: false, code: 'not_found' });
  });
});

describe('updateQuestDraft', () => {
  it('patches the title and keeps the helper thread', async () => {
    const r = await updateQuestDraft(
      { spaceSlug: 'alpha', draftId: 42, title: 'Cleaner water' },
      writeCtx as never,
      writeDeps(),
    );
    expect(r).toMatchObject({
      ok: true,
      data: {
        draftId: 42,
        spaceSlug: 'alpha',
        changed: ['title'],
      },
    });
    const saved = saveDraft.mock.calls[0]![1];
    expect(saved.payload.draft.name).toBe('Cleaner water');
    expect(saved.payload.draft.scopeInMarkdown).toBe('1. Survey\n2. Install');
    expect(saved.payload.draft.milestones[0]).toMatchObject({
      id: 99,
      insertedNew: true,
    });
    expect(saved.payload.draft.members[0]).toMatchObject({
      id: 11,
      memberAvatarUrl: 'https://example.org/bob.png',
    });
    expect(saved.payload.messages[0].text).toBe('keep this helper thread');
    expect(saved.payload.step).toBe(4);
    expect(saved.expectedUpdatedAt).toBe('2026-12-01T00:00:00.000Z');
    expect(take).toHaveBeenCalledWith('quests.draft:test-channel:7');
  });

  it('maps the same person named twice with different casing', async () => {
    const r = await updateQuestDraft(
      {
        spaceSlug: 'alpha',
        draftId: 42,
        milestones: [
          {
            name: 'Survey',
            owner: 'ana',
            tasks: [
              { title: 'Walk', assignee: 'ana' },
              { title: 'Write', assignee: 'Ana' },
            ],
          },
        ],
      },
      writeCtx as never,
      writeDeps(),
    );
    expect(r).toMatchObject({ ok: true, data: { changed: ['milestones'] } });
    expect(
      saveDraft.mock.calls[0]![1].payload.draft.milestones[0],
    ).toMatchObject({
      ownerPersonId: 8,
      tasks: [
        expect.objectContaining({
          title: 'Walk',
          assigneePersonId: 8,
        }),
        expect.objectContaining({
          title: 'Write',
          assigneePersonId: 8,
        }),
      ],
    });
  });

  it('resolves a new lead by handle', async () => {
    const r = await updateQuestDraft(
      { spaceSlug: 'alpha', draftId: 42, lead: 'bob' },
      writeCtx as never,
      writeDeps(),
    );
    expect(r).toMatchObject({ ok: true, data: { changed: ['lead'] } });
    expect(saveDraft.mock.calls[0]![1].payload.draft).toMatchObject({
      selectedLeadPersonId: 9,
      leadName: 'Bob Rivers',
    });
  });

  it('maps a collaborative conflict', async () => {
    saveDraft.mockResolvedValue({ ok: false, error: 'conflict' });
    expect(
      await updateQuestDraft(
        { spaceSlug: 'alpha', draftId: 42, title: 'X' },
        writeCtx as never,
        writeDeps(),
      ),
    ).toMatchObject({ ok: false, code: 'conflict', field: 'draft' });
  });

  it('refuses an empty patch', async () => {
    expect(
      await updateQuestDraft(
        { spaceSlug: 'alpha', draftId: 42 },
        writeCtx as never,
        writeDeps(),
      ),
    ).toMatchObject({ ok: false, code: 'invalid_input', field: 'empty' });
    expect(saveDraft).not.toHaveBeenCalled();
  });
});

describe('deleteQuestDraft', () => {
  it('deletes as the author', async () => {
    expect(
      await deleteQuestDraft(
        { spaceSlug: 'alpha', draftId: 42 },
        writeCtx as never,
        writeDeps(),
      ),
    ).toMatchObject({
      ok: true,
      data: { draftId: 42, spaceSlug: 'alpha', spaceId: 5 },
    });
    expect(deleteDraft).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        spaceSlug: 'alpha',
        draftId: 42,
        actorPersonId: 7,
      }),
    );
  });

  it('maps author-only as forbidden', async () => {
    deleteDraft.mockResolvedValue({ ok: false, error: 'forbidden' });
    expect(
      await deleteQuestDraft(
        { spaceSlug: 'alpha', draftId: 42 },
        writeCtx as never,
        writeDeps(),
      ),
    ).toMatchObject({ ok: false, code: 'forbidden', field: 'draft' });
  });
});
