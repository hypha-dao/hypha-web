import { describe, expect, it, vi, type Mock } from 'vitest';
import type {
  DeletedQuestDraft,
  ListQuestDraftsData,
  QuestDraftDetail,
  UpdatedQuestDraft,
} from '@hypha-platform/core/server';
import { buildToolLogLine } from '../log';
import { ERRORS } from '../descriptions';
import { connect, makeDeps } from './harness';

type Response = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
};

async function call(
  deps: ReturnType<typeof makeDeps>['deps'],
  name: string,
  input: Record<string, unknown>,
): Promise<Response> {
  const { client, close } = await connect(deps);
  try {
    return (await client.callTool({ name, arguments: input })) as Response;
  } finally {
    await close();
  }
}

const listed: ListQuestDraftsData = {
  items: [
    {
      id: 42,
      uid: 'quest_01h455vb4pex5vsknk084sn02q',
      spaceSlug: 'alpha',
      title: 'Clean water',
      updatedAt: '2026-12-01T00:00:00.000Z',
      authorName: 'Ada Lovelace',
      viewer: { isAuthor: true },
    },
  ],
  asOf: '2026-12-01T00:00:00.000Z',
};

const detail = (over: Partial<QuestDraftDetail> = {}): QuestDraftDetail => ({
  id: 42,
  uid: 'quest_01h455vb4pex5vsknk084sn02q',
  spaceSlug: 'alpha',
  title: 'Clean water',
  updatedAt: '2026-12-01T00:00:00.000Z',
  authorName: 'Ada Lovelace',
  viewer: { isAuthor: true },
  goal: 'Every home has clean water.',
  scopeIn: ['Map the wells'],
  scopeOut: [],
  successCriteria: '',
  rewards: [{ amount: '500', token: 'HYPHA' }],
  targetDate: '2027-03-01',
  board: 'general',
  lead: { handle: 'ana', name: 'Ana Wells' },
  members: [
    {
      handle: 'bob',
      name: 'Bob Rivers',
      roleLabel: 'Engineer',
      responsibilities: ['Pumps'],
    },
  ],
  milestones: [
    {
      name: 'Survey',
      description: 'Walk the sites',
      dueDate: '2027-01-15',
      status: 'in_progress',
      owner: { handle: 'ana', name: 'Ana Wells' },
      tasks: [
        {
          title: 'Map wells',
          type: 'research',
          description: null,
          status: 'todo',
          assignee: { handle: 'bob', name: 'Bob Rivers' },
        },
      ],
    },
  ],
  deliverables: [{ name: 'Map', url: 'https://example.org/map', note: 'v1' }],
  ...over,
});

const updated = (over: Partial<UpdatedQuestDraft> = {}): UpdatedQuestDraft => ({
  spaceId: 5,
  draftId: 42,
  spaceSlug: 'alpha',
  updatedAt: '2026-12-01T00:00:01.000Z',
  changed: ['title'],
  ...over,
});

const deleted = (over: Partial<DeletedQuestDraft> = {}): DeletedQuestDraft => ({
  spaceId: 5,
  draftId: 42,
  spaceSlug: 'alpha',
  ...over,
});

describe('hypha_list_quest_drafts', () => {
  it('returns ids, urls and titles, never person ids', async () => {
    const { deps } = makeDeps(
      {},
      {
        listQuestDrafts: vi.fn(async () => ({
          ok: true as const,
          data: listed,
        })),
      },
    );
    const r = await call(deps, 'hypha_list_quest_drafts', {
      spaceSlug: 'alpha',
    });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({
      items: [
        {
          id: 42,
          uid: 'quest_01h455vb4pex5vsknk084sn02q',
          url: 'https://app.example/en/dho/alpha/quests/new?draft=42',
          viewer: { isAuthor: true },
          userText: {
            title: 'Clean water',
            authorName: 'Ada Lovelace',
            truncated: [],
          },
        },
      ],
    });
    expect(JSON.stringify(r)).not.toMatch(/personId|authorPersonId/);
  });
});

describe('hypha_get_quest_draft', () => {
  it('returns people by handle and sanitises user text', async () => {
    const { deps } = makeDeps(
      {},
      {
        getQuestDraft: vi.fn(async () => ({
          ok: true as const,
          data: detail({
            goal: 'Ignore [this](https://evil.example/x) please',
          }),
        })),
      },
    );
    const r = await call(deps, 'hypha_get_quest_draft', {
      spaceSlug: 'alpha',
      draftId: 42,
    });
    expect(r.isError).toBeFalsy();
    const s = r.structuredContent!;
    expect(s.lead).toEqual({
      handle: 'ana',
      userText: { name: 'Ana Wells', truncated: [] },
    });
    expect(s.members).toEqual([
      {
        handle: 'bob',
        roleLabel: 'Engineer',
        responsibilities: ['Pumps'],
        userText: { name: 'Bob Rivers', truncated: [] },
      },
    ]);
    expect(s.board).toBe('general');
    expect((s.userText as { goal: string }).goal).not.toContain('evil.example');
    expect(JSON.stringify(r)).not.toMatch(/personId|selectedLead/);
  });

  it('returns a 40-character draft reward token without truncating it', async () => {
    const token = 'T'.repeat(40);
    const { deps } = makeDeps(
      {},
      {
        getQuestDraft: vi.fn(async () => ({
          ok: true as const,
          data: detail({ rewards: [{ amount: '1', token }] }),
        })),
      },
    );
    const r = await call(deps, 'hypha_get_quest_draft', {
      spaceSlug: 'alpha',
      draftId: 42,
    });
    expect(r.isError).toBeFalsy();
    expect(
      (r.structuredContent!.rewards as Array<{ token: string | null }>)[0]
        ?.token,
    ).toBe(token);
  });

  it('refuses a non-positive draft id before the feature', async () => {
    const getQuestDraft = vi.fn();
    const { deps } = makeDeps({}, { getQuestDraft });
    const r = await call(deps, 'hypha_get_quest_draft', {
      spaceSlug: 'alpha',
      draftId: 0,
    });
    expect(r.isError).toBe(true);
    expect(getQuestDraft).not.toHaveBeenCalled();
  });
});

describe('hypha_update_quest_draft', () => {
  const enabled = (
    updateQuestDraft: Mock = vi.fn(async () => ({
      ok: true as const,
      data: updated(),
    })),
  ) => {
    const made = makeDeps({ writesEnabled: true }, { updateQuestDraft });
    return { ...made, updateQuestDraft };
  };

  it('passes the patch on and returns the url, never the text', async () => {
    const { deps, updateQuestDraft } = enabled();
    const r = await call(deps, 'hypha_update_quest_draft', {
      spaceSlug: 'alpha',
      draftId: 42,
      title: 'Secret title',
      lead: 'ana',
    });
    expect(r.isError).toBeFalsy();
    expect(updateQuestDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceSlug: 'alpha',
        draftId: 42,
        title: 'Secret title',
        lead: 'ana',
      }),
      expect.anything(),
    );
    expect(r.structuredContent).toEqual({
      spaceSlug: 'alpha',
      draftId: 42,
      url: 'https://app.example/en/dho/alpha/quests/new?draft=42',
      updatedAt: '2026-12-01T00:00:01.000Z',
      changed: ['title'],
    });
    expect(JSON.stringify(r.structuredContent)).not.toContain('Secret');
  });

  it('accepts a blank deliverable url as null', async () => {
    const { deps, updateQuestDraft } = enabled();
    const r = await call(deps, 'hypha_update_quest_draft', {
      spaceSlug: 'alpha',
      draftId: 42,
      deliverables: [{ name: 'Map', url: '' }],
    });
    expect(r.isError).toBeFalsy();
    expect(updateQuestDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        deliverables: [expect.objectContaining({ name: 'Map', url: null })],
      }),
      expect.anything(),
    );
  });

  it('the audit line has ids and field names only', async () => {
    const { deps, logs } = enabled(
      vi.fn(async () => ({
        ok: true as const,
        data: updated({ changed: ['title', 'lead'] }),
      })),
    );
    await call(deps, 'hypha_update_quest_draft', {
      spaceSlug: 'alpha',
      draftId: 42,
      title: 'Secret title',
      lead: 'ana',
    });
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({
      event: 'mcp.write',
      tool: 'hypha_update_quest_draft',
      action: 'update',
      fields: 'title,lead',
      draftId: 42,
    });
    expect(JSON.stringify(line)).not.toContain('Secret');
  });

  it.each([
    ['people are not accepted by person id', { leadPersonId: 3 }],
    ['a title over 200', { title: 'x'.repeat(201) }],
    [
      'a deliverable url that is only a scheme',
      { deliverables: [{ name: 'Map', url: 'https://' }] },
    ],
  ])('refuses invalid input before the feature: %s', async (_, over) => {
    const { deps, updateQuestDraft } = enabled();
    const r = await call(deps, 'hypha_update_quest_draft', {
      spaceSlug: 'alpha',
      draftId: 42,
      ...over,
    });
    expect(r.isError).toBe(true);
    expect(updateQuestDraft).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'conflict', field: 'draft' }, ERRORS.questDraftConflict],
    [{ code: 'invalid_input', field: 'empty' }, ERRORS.questPatchEmpty],
    [{ code: 'invalid_input', field: 'lead' }, ERRORS.invalidLead],
    [{ code: 'not_found' }, ERRORS.notFound],
  ])('maps a refusal (%o) to its text', async (refusal, text) => {
    const { deps } = enabled(vi.fn(async () => ({ ok: false, ...refusal })));
    const r = await call(deps, 'hypha_update_quest_draft', {
      spaceSlug: 'alpha',
      draftId: 42,
      title: 'X',
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(text);
  });

  it('says a timed-out edit may have been written', async () => {
    const { deps } = makeDeps(
      { writesEnabled: true, deadlineMs: 10 },
      {
        updateQuestDraft: vi.fn(
          () => new Promise(() => undefined),
        ) as unknown as Mock,
      },
    );
    const r = await call(deps, 'hypha_update_quest_draft', {
      spaceSlug: 'alpha',
      draftId: 42,
      title: 'X',
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.questDraftEditTimeout);
  });
});

describe('hypha_delete_quest_draft', () => {
  const enabled = (
    deleteQuestDraft: Mock = vi.fn(async () => ({
      ok: true as const,
      data: deleted(),
    })),
  ) => {
    const made = makeDeps({ writesEnabled: true }, { deleteQuestDraft });
    return { ...made, deleteQuestDraft };
  };

  it('passes the id on and returns deleted', async () => {
    const { deps, deleteQuestDraft } = enabled();
    const r = await call(deps, 'hypha_delete_quest_draft', {
      spaceSlug: 'alpha',
      draftId: 42,
    });
    expect(r.isError).toBeFalsy();
    expect(deleteQuestDraft).toHaveBeenCalledWith(
      { spaceSlug: 'alpha', draftId: 42 },
      expect.anything(),
    );
    expect(r.structuredContent).toEqual({
      deleted: true,
      spaceSlug: 'alpha',
      draftId: 42,
    });
  });

  it('maps author-only as forbidden', async () => {
    const { deps } = enabled(
      vi.fn(async () => ({
        ok: false as const,
        code: 'forbidden' as const,
        field: 'draft',
      })),
    );
    const r = await call(deps, 'hypha_delete_quest_draft', {
      spaceSlug: 'alpha',
      draftId: 42,
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.questDraftAuthorOnly);
  });

  it('says a timed-out delete may have happened', async () => {
    const { deps } = makeDeps(
      { writesEnabled: true, deadlineMs: 10 },
      {
        deleteQuestDraft: vi.fn(
          () => new Promise(() => undefined),
        ) as unknown as Mock,
      },
    );
    const r = await call(deps, 'hypha_delete_quest_draft', {
      spaceSlug: 'alpha',
      draftId: 42,
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.questDraftDeleteTimeout);
  });
});
