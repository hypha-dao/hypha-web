import { describe, expect, it, vi, type Mock } from 'vitest';
import type {
  CreatedQuestTask,
  ListQuestTasksData,
  QuestTaskDetail,
  QuestTaskItem,
  UpdatedQuestTask,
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

const item = (over: Partial<QuestTaskItem> = {}): QuestTaskItem => ({
  slug: 'write-brief',
  status: 'todo',
  type: 'content',
  milestoneOrder: 2,
  milestoneName: 'Dig',
  title: 'Write the brief',
  description: 'Secret notes',
  assignees: ['Ada Lovelace'],
  checklist: [{ text: 'Outline', done: true }],
  createdByName: 'Ada Lovelace',
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
  ...over,
});

const listed = (
  over: Partial<ListQuestTasksData> = {},
): ListQuestTasksData => ({
  spaceSlug: 'alpha',
  questSlug: 'clean-water',
  items: [item()],
  total: 1,
  asOf: '2026-12-11T00:00:00.000Z',
  ...over,
});

const detail = (over: Partial<QuestTaskDetail> = {}): QuestTaskDetail => ({
  ...item(),
  activity: [
    {
      kind: 'created',
      actorName: 'Ada Lovelace',
      from: null,
      to: 'M2',
      assigneeName: null,
      createdAt: '2026-12-11T00:00:00.000Z',
    },
  ],
  ...over,
});

const created = (over: Partial<CreatedQuestTask> = {}): CreatedQuestTask => ({
  spaceId: 5,
  questId: 77,
  taskId: 55,
  spaceSlug: 'alpha',
  questSlug: 'clean-water',
  task: item(),
  ...over,
});

const updated = (over: Partial<UpdatedQuestTask> = {}): UpdatedQuestTask => ({
  ...created(),
  fields: ['status'],
  ...over,
});

const createArgs = {
  spaceSlug: 'alpha',
  questSlug: 'clean-water',
  title: 'Secret title',
  milestone: 2,
  assignees: ['ada'],
};

const enabled = (
  over: {
    listQuestTasks?: Mock;
    getQuestTask?: Mock;
    createQuestTask?: Mock;
    updateQuestTask?: Mock;
  } = {},
) => {
  const listQuestTasks =
    over.listQuestTasks ??
    vi.fn(async () => ({ ok: true as const, data: listed() }));
  const getQuestTask =
    over.getQuestTask ??
    vi.fn(async () => ({ ok: true as const, data: detail() }));
  const createQuestTask =
    over.createQuestTask ??
    vi.fn(async () => ({ ok: true as const, data: created() }));
  const updateQuestTask =
    over.updateQuestTask ??
    vi.fn(async () => ({ ok: true as const, data: updated() }));
  const made = makeDeps(
    { writesEnabled: true },
    { listQuestTasks, getQuestTask, createQuestTask, updateQuestTask },
  );
  return {
    ...made,
    listQuestTasks,
    getQuestTask,
    createQuestTask,
    updateQuestTask,
  };
};

describe('hypha_list_quest_tasks', () => {
  it('returns sanitised tasks with the task url, never a person id or chat room', async () => {
    const { deps, listQuestTasks } = enabled();
    const r = await call(deps, 'hypha_list_quest_tasks', {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
    });
    expect(r.isError).toBeFalsy();
    expect(listQuestTasks).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        paging: { offset: 0, limit: 20 },
      }),
      expect.anything(),
    );
    expect(r.structuredContent).toMatchObject({
      total: 1,
      showing: 1,
      items: [
        {
          slug: 'write-brief',
          url: 'https://app.example/en/dho/alpha/quests/quest/clean-water/tasks/write-brief',
          status: 'todo',
          milestoneOrder: 2,
        },
      ],
    });
    const text = JSON.stringify(r.structuredContent);
    expect(text).not.toContain('personId');
    expect(text).not.toContain('chatRoom');
    expect(text).not.toContain('0x');
  });

  it('an invalid cursor never reaches the feature', async () => {
    const { deps, listQuestTasks } = enabled();
    const r = await call(deps, 'hypha_list_quest_tasks', {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      cursor: 'nope',
    });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(ERRORS.invalidCursor);
    expect(listQuestTasks).not.toHaveBeenCalled();
  });
});

describe('hypha_get_quest_task', () => {
  it('returns activity and checklist, sanitised', async () => {
    const { deps } = enabled();
    const r = await call(deps, 'hypha_get_quest_task', {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      taskSlug: 'write-brief',
    });
    expect(r.structuredContent).toMatchObject({
      slug: 'write-brief',
      activity: [{ kind: 'created', to: 'M2' }],
    });
    expect(JSON.stringify(r.structuredContent)).not.toContain('actorId');
  });
});

describe('hypha_create_quest_task', () => {
  it('passes the fields on and returns the task url, never echoing secret text as audit', async () => {
    const { deps, createQuestTask, logs } = enabled();
    const r = await call(deps, 'hypha_create_quest_task', createArgs);
    expect(r.isError).toBeFalsy();
    expect(createQuestTask).toHaveBeenCalledWith(
      expect.objectContaining(createArgs),
      expect.anything(),
    );
    expect(r.structuredContent).toMatchObject({
      slug: 'write-brief',
      url: 'https://app.example/en/dho/alpha/quests/quest/clean-water/tasks/write-brief',
    });
    const line = buildToolLogLine(logs[0]!);
    expect(line).toMatchObject({
      event: 'mcp.write',
      tool: 'hypha_create_quest_task',
      action: 'create',
      taskId: 55,
      questId: 77,
    });
    expect(JSON.stringify(line)).not.toContain('Secret');
  });

  it.each([
    ['an empty title', { title: '  ' }],
    [
      'too many assignees',
      { assignees: Array.from({ length: 41 }, () => 'a') },
    ],
    [
      'too many checklist items',
      { checklist: Array.from({ length: 51 }, () => ({ text: 'x' })) },
    ],
    ['a milestone that is not a whole number', { milestone: 1.5 }],
  ])('refuses invalid input before the feature: %s', async (_, over) => {
    const { deps, createQuestTask } = enabled();
    const r = await call(deps, 'hypha_create_quest_task', {
      ...createArgs,
      ...over,
    });
    expect(r.isError).toBe(true);
    expect(createQuestTask).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'forbidden', field: 'quest' }, ERRORS.questTaskMemberOnly],
    [{ code: 'archived' }, ERRORS.questTaskArchived],
    [{ code: 'not_active' }, ERRORS.questTaskNotActive],
    [
      { code: 'invalid_input', field: 'milestone' },
      ERRORS.invalidTaskMilestone,
    ],
    [{ code: 'invalid_input', field: 'assignees' }, ERRORS.invalidAssignees],
    [
      { code: 'invalid_input', field: 'assigneesRoster' },
      ERRORS.assigneesNoRoster,
    ],
    [
      { code: 'invalid_input', field: 'assigneesRosterUnavailable' },
      ERRORS.assigneesRosterUnavailable,
    ],
    [
      { code: 'rate_limited', retryAfterSeconds: 5 },
      `${ERRORS.questTaskRateLimited} Try again in 5 seconds.`,
    ],
  ])('maps a refusal (%o) to its text', async (refusal, text) => {
    const { deps } = enabled({
      createQuestTask: vi.fn(async () => ({ ok: false, ...refusal })),
    });
    const r = await call(deps, 'hypha_create_quest_task', createArgs);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toBe(text);
  });
});

describe('hypha_update_quest_task', () => {
  it('passes the patch on and lists the changed fields', async () => {
    const { deps, updateQuestTask, logs } = enabled();
    const r = await call(deps, 'hypha_update_quest_task', {
      spaceSlug: 'alpha',
      questSlug: 'clean-water',
      taskSlug: 'write-brief',
      status: 'done',
    });
    expect(updateQuestTask).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'done', taskSlug: 'write-brief' }),
      expect.anything(),
    );
    expect(r.structuredContent).toMatchObject({ changed: ['status'] });
    expect(buildToolLogLine(logs[0]!)).toMatchObject({
      event: 'mcp.write',
      action: 'update',
      fields: 'status',
      taskId: 55,
    });
  });
});
