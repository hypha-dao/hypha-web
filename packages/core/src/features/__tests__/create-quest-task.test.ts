import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_request: unknown, ...a: unknown[]) =>
    findSpace(...a),
}));
const decide = vi.fn();
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: (...a: unknown[]) => decide(...a),
}));
const listing = vi.fn();
const createRecord = vi.fn();
vi.mock('../../data-access/quests', () => ({
  readQuestsListing: (_r: unknown, ...a: unknown[]) => listing(...a),
  createQuestTaskRecord: (...a: unknown[]) => createRecord(...a),
}));
const resolveHandles = vi.fn();
vi.mock('../mention-people', () => ({
  resolveHandlesToPeople: (...a: unknown[]) => resolveHandles(...a),
}));

import { createQuestTask } from '../create-quest-task';
import { mcpClientOrigin } from '../../origin';

const CLIENT = 'https://client.example/meta.json';
const ORIGIN = mcpClientOrigin({ clientId: CLIENT, clientName: 'Example AI' });
const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    person: { id: 7, name: 'Ada', surname: 'Lovelace', avatarUrl: 'a.png' },
    address: '0x1',
    via: {
      clientId: CLIENT,
      scopes: ['spaces:read', 'quests:write'],
      spaceGrants: null,
      clientName: 'Example AI',
    },
    ...over,
  } as never);
const ctx = (c = caller()) => ({ actor: c, origin: ORIGIN });
const take = vi.fn();
const deps = () => ({ rateLimiter: { take } });
const input = {
  spaceSlug: 'alpha',
  questSlug: 'clean-water',
  title: 'Write the brief',
  milestone: 2,
  assignees: ['ada'],
  checklist: [{ text: 'Outline' }],
};
const run = (i: unknown = input, c: unknown = ctx()) =>
  createQuestTask(i as never, c as never, deps());

const quest = (over: Record<string, unknown> = {}) => ({
  id: 77,
  slug: 'clean-water',
  status: 'active',
  leadPersonId: 3,
  members: [{ personId: 7 }],
  milestones: [
    { id: 9, order: 1, name: 'Survey' },
    { id: 10, order: 2, name: 'Dig' },
  ],
  ...over,
});

const task = {
  id: 55,
  questId: 77,
  milestoneId: 10,
  slug: 'write-the-brief',
  title: 'Write the brief',
  description: '',
  status: 'todo',
  type: 'engineering',
  assigneeIds: [7],
  assignees: [{ personId: 7, name: 'Ada Lovelace', avatarUrl: null }],
  checklist: [{ id: 1, text: 'Outline', done: false, order: 0 }],
  activity: [],
  createdByPersonId: 7,
  createdByName: 'Ada Lovelace',
  createdByAvatarUrl: null,
  chatRoomId: '!room',
  messageCount: 0,
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({
    id: 5,
    slug: 'alpha',
    web3SpaceId: 50,
  });
  decide.mockResolvedValue({ ok: true });
  take.mockResolvedValue({ ok: true });
  listing.mockResolvedValue({ items: [quest()], total: 1 });
  resolveHandles.mockResolvedValue({
    ok: true,
    people: [{ id: 7, slug: 'ada' }],
  });
  createRecord.mockResolvedValue({ ok: true, task });
});

describe('createQuestTask', () => {
  it('creates through the app function as the person, mapping milestone order and handles', async () => {
    const r = await run();
    expect(r).toMatchObject({
      ok: true,
      data: {
        spaceId: 5,
        questId: 77,
        taskId: 55,
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        task: {
          slug: 'write-the-brief',
          milestoneOrder: 2,
          assignees: ['Ada Lovelace'],
        },
      },
    });
    expect(JSON.stringify(r)).not.toContain('!room');
    expect(JSON.stringify(r)).not.toContain('personId');
    expect(createRecord).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        input: expect.objectContaining({
          title: 'Write the brief',
          milestoneId: 10,
          assigneeIds: [7],
        }),
        actor: { id: 7, name: 'Ada Lovelace', avatarUrl: 'a.png' },
      }),
    );
    expect(take).toHaveBeenCalledWith('quests.task:7');
  });

  it('only the quest lead and members: anyone else is refused, and spends nothing', async () => {
    listing.mockResolvedValue({
      items: [quest({ leadPersonId: 3, members: [{ personId: 8 }] })],
    });
    expect(await run()).toMatchObject({
      ok: false,
      code: 'forbidden',
      field: 'quest',
    });
    expect(take).not.toHaveBeenCalled();
    expect(createRecord).not.toHaveBeenCalled();
  });

  it.each([
    ['archived', 'archived'],
    ['proposed', 'not_active'],
    ['completed', 'not_active'],
  ])('a %s quest takes no task (%s)', async (status, code) => {
    listing.mockResolvedValue({ items: [quest({ status })] });
    expect(await run()).toMatchObject({ ok: false, code });
    expect(createRecord).not.toHaveBeenCalled();
  });

  it('a paused quest takes tasks', async () => {
    listing.mockResolvedValue({ items: [quest({ status: 'paused' })] });
    expect(await run()).toMatchObject({ ok: true });
  });

  it('a milestone must be one of the quest', async () => {
    expect(await run({ ...input, milestone: 9 })).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'milestone',
    });
    expect(createRecord).not.toHaveBeenCalled();
  });

  it('passes on a handle that is not a member', async () => {
    resolveHandles.mockResolvedValue({
      ok: false,
      code: 'invalid_input',
      field: 'assignees',
    });
    expect(await run()).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'assignees',
    });
    expect(createRecord).not.toHaveBeenCalled();
  });

  it('rate limited per person', async () => {
    take.mockResolvedValue({ ok: false, retryAfterSeconds: 4 });
    expect(await run()).toMatchObject({
      ok: false,
      code: 'rate_limited',
      retryAfterSeconds: 4,
    });
    expect(createRecord).not.toHaveBeenCalled();
  });

  it.each([
    ['assignees', 'assignees'],
    ['roster_unavailable', 'assigneesRosterUnavailable'],
    ['milestone', 'milestone'],
  ] as const)(
    'maps a mutation %s refusal onto field %s',
    async (reason, field) => {
      createRecord.mockResolvedValue({
        ok: false,
        error: 'invalid_input',
        reason,
      });
      expect(await run()).toMatchObject({
        ok: false,
        code: 'invalid_input',
        field,
      });
    },
  );
});
