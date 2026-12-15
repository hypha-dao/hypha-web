import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_request: unknown, ...a: unknown[]) =>
    findSpace(...a),
}));
const decide = vi.fn();
vi.mock('../../access/policy', () => ({
  decideSpaceAccess: (...a: unknown[]) => decide(...a),
}));
const listing = vi.fn();
const listTasks = vi.fn();
const getBySlug = vi.fn();
vi.mock('../../data-access/quests', () => ({
  readQuestsListing: (_r: unknown, ...a: unknown[]) => listing(...a),
  listQuestTasksForQuest: (_r: unknown, ...a: unknown[]) => listTasks(...a),
  getQuestTaskBySlug: (_r: unknown, ...a: unknown[]) => getBySlug(...a),
}));

import { listQuestTasks } from '../list-quest-tasks';
import { getQuestTask } from '../get-quest-task';

const caller = {
  kind: 'user',
  person: { id: 7 },
  address: '0x1',
  via: { clientId: 'c', scopes: ['spaces:read'], spaceGrants: null },
};
const ctx = { actor: caller };

const quest = {
  id: 77,
  slug: 'clean-water',
  status: 'active',
  milestones: [{ id: 10, order: 2, name: 'Dig' }],
};
const task = {
  id: 55,
  questId: 77,
  milestoneId: 10,
  slug: 'write-brief',
  title: 'Write the brief',
  description: 'Do it',
  status: 'todo',
  type: 'content',
  assigneeIds: [7],
  assignees: [{ personId: 7, name: 'Ada Lovelace', avatarUrl: 'x.png' }],
  checklist: [{ id: 1, text: 'Outline', done: true, order: 0 }],
  activity: [
    {
      id: 1,
      taskId: 55,
      actorId: 7,
      actorName: 'Ada Lovelace',
      actorAvatarUrl: 'x.png',
      kind: 'created',
      from: null,
      to: 'M2',
      assigneeId: null,
      assigneeName: null,
      createdAt: '2026-12-11T00:00:00.000Z',
    },
  ],
  createdByPersonId: 7,
  createdByName: 'Ada Lovelace',
  createdByAvatarUrl: 'x.png',
  chatRoomId: '!room',
  messageCount: 3,
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ outcome: 'full' });
  listing.mockResolvedValue({ items: [quest], total: 1 });
  listTasks.mockResolvedValue([task]);
  getBySlug.mockResolvedValue(task);
});

describe('listQuestTasks', () => {
  it('returns presentation without ids, avatars or chat rooms', async () => {
    const r = await listQuestTasks(
      {
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        paging: { offset: 0, limit: 20 },
      },
      ctx as never,
    );
    expect(r).toMatchObject({
      ok: true,
      data: {
        total: 1,
        items: [
          {
            slug: 'write-brief',
            milestoneOrder: 2,
            assignees: ['Ada Lovelace'],
            checklist: [{ text: 'Outline', done: true }],
          },
        ],
      },
    });
    const text = JSON.stringify(r);
    expect(text).not.toContain('!room');
    expect(text).not.toContain('personId');
    expect(text).not.toContain('x.png');
  });

  it('filters by milestone order, status and title query', async () => {
    const r = await listQuestTasks(
      {
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        milestone: 2,
        status: 'todo',
        query: 'brief',
        paging: { offset: 0, limit: 20 },
      },
      ctx as never,
    );
    expect(r).toMatchObject({ ok: true, data: { total: 1 } });
    const empty = await listQuestTasks(
      {
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        milestone: 1,
        paging: { offset: 0, limit: 20 },
      },
      ctx as never,
    );
    expect(empty).toMatchObject({ ok: true, data: { total: 0, items: [] } });
  });

  it('a space the caller may not see is not found', async () => {
    decide.mockResolvedValue({
      outcome: 'none',
      failure: { ok: false, code: 'forbidden' },
    });
    expect(
      await listQuestTasks(
        {
          spaceSlug: 'alpha',
          questSlug: 'clean-water',
          paging: { offset: 0, limit: 20 },
        },
        ctx as never,
      ),
    ).toMatchObject({ ok: false, code: 'not_found' });
    expect(listTasks).not.toHaveBeenCalled();
  });
});

describe('getQuestTask', () => {
  it('returns activity without ids or avatars', async () => {
    const r = await getQuestTask(
      {
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        taskSlug: 'write-brief',
      },
      ctx as never,
    );
    expect(r).toMatchObject({
      ok: true,
      data: {
        slug: 'write-brief',
        activity: [{ kind: 'created', actorName: 'Ada Lovelace', to: 'M2' }],
      },
    });
    const text = JSON.stringify(r);
    expect(text).not.toContain('actorId');
    expect(text).not.toContain('x.png');
    expect(text).not.toContain('!room');
  });

  it('unknown task is not found', async () => {
    getBySlug.mockResolvedValue(null);
    expect(
      await getQuestTask(
        {
          spaceSlug: 'alpha',
          questSlug: 'clean-water',
          taskSlug: 'missing',
        },
        ctx as never,
      ),
    ).toMatchObject({ ok: false, code: 'not_found' });
  });
});
