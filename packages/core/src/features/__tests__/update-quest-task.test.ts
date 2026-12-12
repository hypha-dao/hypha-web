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
const updateRecord = vi.fn();
vi.mock('../../data-access/quests', () => ({
  readQuestsListing: (_r: unknown, ...a: unknown[]) => listing(...a),
  updateQuestTaskRecord: (...a: unknown[]) => updateRecord(...a),
}));
const resolveHandles = vi.fn();
vi.mock('../mention-people', () => ({
  resolveHandlesToPeople: (...a: unknown[]) => resolveHandles(...a),
}));

import { updateQuestTask } from '../update-quest-task';
import { mcpClientOrigin } from '../../origin';

const CLIENT = 'https://client.example/meta.json';
const ORIGIN = mcpClientOrigin({ clientId: CLIENT, clientName: 'Example AI' });
const caller = {
  kind: 'user',
  person: { id: 7, name: 'Ada', surname: 'Lovelace', avatarUrl: 'a.png' },
  address: '0x1',
  via: {
    clientId: CLIENT,
    scopes: ['spaces:read', 'quests:write'],
    spaceGrants: null,
    clientName: 'Example AI',
  },
};
const ctx = { actor: caller, origin: ORIGIN };
const take = vi.fn();
const deps = () => ({ rateLimiter: { take } });
const input = {
  spaceSlug: 'alpha',
  questSlug: 'clean-water',
  taskSlug: 'write-brief',
  status: 'done',
};
const run = (i: unknown = input) =>
  updateQuestTask(i as never, ctx as never, deps());

const quest = (over: Record<string, unknown> = {}) => ({
  id: 77,
  slug: 'clean-water',
  status: 'active',
  leadPersonId: 7,
  members: [],
  milestones: [{ id: 10, order: 2, name: 'Dig' }],
  ...over,
});

const task = {
  id: 55,
  questId: 77,
  milestoneId: 10,
  slug: 'write-brief',
  title: 'Write the brief',
  description: '',
  status: 'done',
  type: 'engineering',
  assigneeIds: [],
  assignees: [],
  checklist: [],
  activity: [],
  createdByPersonId: 7,
  createdByName: 'Ada Lovelace',
  createdByAvatarUrl: null,
  chatRoomId: null,
  messageCount: 0,
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ ok: true });
  take.mockResolvedValue({ ok: true });
  listing.mockResolvedValue({ items: [quest()], total: 1 });
  resolveHandles.mockResolvedValue({ ok: true, people: [] });
  updateRecord.mockResolvedValue({ ok: true, task });
});

describe('updateQuestTask', () => {
  it('patches only the given fields and names them on the result', async () => {
    const r = await run();
    expect(r).toMatchObject({
      ok: true,
      data: { taskId: 55, fields: ['status'] },
    });
    expect(updateRecord).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        taskSlug: 'write-brief',
        patch: expect.objectContaining({ status: 'done' }),
      }),
    );
  });

  it('refuses a call with no field to change', async () => {
    expect(
      await run({
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        taskSlug: 'write-brief',
      }),
    ).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(findSpace).not.toHaveBeenCalled();
  });

  it('maps a missing task after the checks', async () => {
    updateRecord.mockResolvedValue({ ok: false, error: 'not_found' });
    expect(await run()).toMatchObject({ ok: false, code: 'not_found' });
  });

  it.each([
    ['assignees', 'assignees'],
    ['roster_unavailable', 'assigneesRosterUnavailable'],
    ['milestone', 'milestone'],
  ] as const)(
    'maps a mutation %s refusal onto field %s',
    async (reason, field) => {
      updateRecord.mockResolvedValue({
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
