import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const readSpaceRoster = vi.fn();
vi.mock('../../../access/chain-reads', () => ({
  readSpaceRoster: (...a: unknown[]) => readSpaceRoster(...a),
}));

const getSpaceQuestBySlug = vi.fn();
vi.mock('../queries', () => ({
  getSpaceQuestBySlug: (...a: unknown[]) => getSpaceQuestBySlug(...a),
}));

const listQuestTasksForQuest = vi.fn();
vi.mock('../task-queries', () => ({
  listQuestTasksForQuest: (...a: unknown[]) => listQuestTasksForQuest(...a),
}));

const matrixCreateRoom = vi.fn();
const matrixInviteUser = vi.fn();
const getMatrixHomeserverUrl = vi.fn();
const getMatrixBotAsToken = vi.fn();
vi.mock('../../../matrix/server/matrix-http-client', () => ({
  matrixCreateRoom: (...a: unknown[]) => matrixCreateRoom(...a),
  matrixInviteUser: (...a: unknown[]) => matrixInviteUser(...a),
  getMatrixHomeserverUrl: () => getMatrixHomeserverUrl(),
  getMatrixBotAsToken: () => getMatrixBotAsToken(),
}));

import {
  memberships,
  people,
  spaceQuestTasks,
  spaceQuests,
  spaces,
} from '@hypha-platform/storage-postgres';
import {
  assertAssigneeIdsAreSpaceMembers,
  createQuestTask,
  provisionTaskChannel,
  updateQuestTask,
} from '../task-mutations';
import type { DatabaseInstance } from '../../../common/server/types';
import type { QuestRecord, QuestTaskRecord } from '../../types';

const TASK: QuestTaskRecord = {
  id: 55,
  questId: 77,
  milestoneId: 10,
  slug: 'write-the-brief',
  title: 'Write the brief',
  description: '',
  status: 'todo',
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

const QUEST = {
  id: 77,
  spaceId: 5,
  slug: 'clean-water',
  name: 'Clean water',
  status: 'active',
  leadPersonId: 7,
  leadName: 'Ada Lovelace',
  members: [{ personId: 7 }],
  milestones: [{ id: 10, order: 2, name: 'Dig' }],
  tasks: [TASK],
} as unknown as QuestRecord;

function thenable<T>(value: T, extra: Record<string, unknown> = {}) {
  return Object.assign(Promise.resolve(value), extra);
}

function rosterDb({
  space = { id: 5, web3SpaceId: 50 },
  memberIds = [] as number[],
  peopleByAddress = [] as Array<{ id: number }>,
} = {}) {
  return {
    select: () => ({
      from(table: unknown) {
        return {
          where() {
            const rows =
              table === spaces
                ? [space]
                : table === memberships
                ? memberIds.map((personId) => ({ personId }))
                : table === people
                ? peopleByAddress
                : [];
            return thenable(rows, {
              limit: async () => rows.slice(0, 1),
            });
          },
        };
      },
    }),
  } as unknown as DatabaseInstance;
}

describe('assertAssigneeIdsAreSpaceMembers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readSpaceRoster.mockResolvedValue({
      members: ['0xaaa0000000000000000000000000000000000001'],
      delegates: ['0xbbb0000000000000000000000000000000000002'],
      delegatesComplete: true,
    });
  });

  it('allows a direct member from the space membership table', async () => {
    expect(
      await assertAssigneeIdsAreSpaceMembers({
        spaceId: 5,
        personIds: [11],
        db: rosterDb({ memberIds: [11] }),
      }),
    ).toBeNull();
  });

  it('allows a space delegate who is not a direct member', async () => {
    expect(
      await assertAssigneeIdsAreSpaceMembers({
        spaceId: 5,
        personIds: [22],
        db: rosterDb({
          memberIds: [],
          peopleByAddress: [{ id: 22 }],
        }),
      }),
    ).toBeNull();
    expect(readSpaceRoster).toHaveBeenCalledWith(50);
  });

  it('refuses an outsider when the roster can be read', async () => {
    readSpaceRoster.mockResolvedValue({
      members: [],
      delegates: [],
      delegatesComplete: true,
    });
    expect(
      await assertAssigneeIdsAreSpaceMembers({
        spaceId: 5,
        personIds: [99],
        db: rosterDb({ memberIds: [11], peopleByAddress: [] }),
      }),
    ).toEqual({ error: 'invalid_input', reason: 'assignees' });
  });

  it('reports roster_unavailable when chain lookup fails and membership does not cover the person', async () => {
    readSpaceRoster.mockRejectedValue(new Error('rate limit'));
    expect(
      await assertAssigneeIdsAreSpaceMembers({
        spaceId: 5,
        personIds: [99],
        db: rosterDb({ memberIds: [11] }),
      }),
    ).toEqual({ error: 'invalid_input', reason: 'roster_unavailable' });
  });
});

describe('provisionTaskChannel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMatrixHomeserverUrl.mockReturnValue('https://matrix.example');
    getMatrixBotAsToken.mockReturnValue('bot-token');
    matrixCreateRoom.mockResolvedValue('!room-sentinel:hs');
    matrixInviteUser.mockResolvedValue(undefined);
  });

  it('still returns the persisted room id when Matrix member lookup fails', async () => {
    const db = {
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [{ id: 55 }],
          }),
        }),
      }),
      select: () => ({
        from: () => ({
          where: async () => {
            throw new Error('matrix lookup failed');
          },
        }),
      }),
    } as unknown as DatabaseInstance;

    await expect(
      provisionTaskChannel({
        taskId: 55,
        title: 'Write the brief',
        memberPersonIds: [7],
        db,
      }),
    ).resolves.toBe('!room-sentinel:hs');
    expect(matrixInviteUser).not.toHaveBeenCalled();
  });
});

function taskWriteDb({
  questStatus = 'active',
  shareModes = [] as string[],
}: {
  questStatus?: string;
  shareModes?: string[];
} = {}) {
  const tx = {
    select: () => ({
      from(table: unknown) {
        return {
          where() {
            const rows =
              table === spaceQuests
                ? [{ id: 77, status: questStatus }]
                : table === spaceQuestTasks
                ? [{ ...TASK, status: 'todo' }]
                : [];
            return thenable(rows, {
              limit: () =>
                thenable(rows.slice(0, 1), {
                  for: async (mode: string) => {
                    if (table === spaceQuests) shareModes.push(mode);
                    return rows.slice(0, 1);
                  },
                }),
              for: async (mode: string) => {
                if (table === spaceQuests) shareModes.push(mode);
                return rows;
              },
            });
          },
        };
      },
    }),
    insert: () => ({
      values: () =>
        thenable(undefined, {
          returning: async () => [
            {
              id: 55,
              questId: 77,
              title: 'Write the brief',
              slug: 'write-the-brief',
            },
          ],
        }),
    }),
    update: () => ({
      set: () => ({
        where: async () => undefined,
      }),
    }),
    delete: () => ({
      where: async () => undefined,
    }),
  };
  const db = {
    transaction: async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
  } as unknown as DatabaseInstance;
  return { db, tx, shareModes };
}

describe('createQuestTask', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSpaceQuestBySlug.mockResolvedValue(QUEST);
    getMatrixHomeserverUrl.mockReturnValue(null);
    getMatrixBotAsToken.mockReturnValue(null);
  });

  it('reads the created task inside the same transaction and locks the quest row', async () => {
    const shareModes: string[] = [];
    const { db, tx } = taskWriteDb({ shareModes });
    listQuestTasksForQuest.mockImplementation(
      async (_args, { db: listedDb }) => {
        expect(listedDb).toBe(tx);
        return [TASK];
      },
    );

    const result = await createQuestTask(
      {
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        input: {
          title: 'Write the brief',
          description: '',
          milestoneId: 10,
          status: 'todo',
          type: 'engineering',
          assigneeIds: [],
          checklist: [],
        },
        actor: { id: 7, name: 'Ada Lovelace' },
      },
      { db },
    );

    expect(result).toMatchObject({ ok: true, task: { id: 55 } });
    expect(shareModes).toEqual(['share']);
    expect(listQuestTasksForQuest).toHaveBeenCalledTimes(1);
  });

  it('starts Matrix provisioning only after the create transaction commits', async () => {
    getMatrixHomeserverUrl.mockReturnValue('https://matrix.example');
    getMatrixBotAsToken.mockReturnValue('bot-token');
    let txCommitted = false;
    matrixCreateRoom.mockImplementation(async () => {
      expect(txCommitted).toBe(true);
      return '!room-after-commit:hs';
    });
    const { db } = taskWriteDb();
    const originalTransaction = db.transaction.bind(db);
    db.transaction = async (cb) => {
      const result = await originalTransaction(cb);
      txCommitted = true;
      return result;
    };
    listQuestTasksForQuest.mockResolvedValue([TASK]);

    await createQuestTask(
      {
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        input: {
          title: 'Write the brief',
          description: '',
          milestoneId: 10,
          status: 'todo',
          type: 'engineering',
          assigneeIds: [],
          checklist: [],
        },
        actor: { id: 7, name: 'Ada Lovelace' },
      },
      { db },
    );

    await vi.waitFor(() => expect(matrixCreateRoom).toHaveBeenCalled());
  });

  it('refuses a missing milestone with reason milestone', async () => {
    const { db } = taskWriteDb();
    expect(
      await createQuestTask(
        {
          spaceSlug: 'alpha',
          questSlug: 'clean-water',
          input: {
            title: 'Write the brief',
            description: '',
            milestoneId: 404,
            status: 'todo',
            type: 'engineering',
            assigneeIds: [],
            checklist: [],
          },
          actor: { id: 7, name: 'Ada Lovelace' },
        },
        { db },
      ),
    ).toEqual({ ok: false, error: 'invalid_input', reason: 'milestone' });
    expect(listQuestTasksForQuest).not.toHaveBeenCalled();
  });
});

describe('updateQuestTask', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSpaceQuestBySlug.mockResolvedValue(QUEST);
  });

  it('locks the quest row for share against a concurrent archive', async () => {
    const shareModes: string[] = [];
    const { db } = taskWriteDb({ shareModes });
    listQuestTasksForQuest.mockResolvedValue([{ ...TASK, status: 'done' }]);

    const result = await updateQuestTask(
      {
        spaceSlug: 'alpha',
        questSlug: 'clean-water',
        taskSlug: 'write-the-brief',
        patch: { status: 'done' },
        actor: { id: 7, name: 'Ada Lovelace' },
      },
      { db },
    );

    expect(result).toMatchObject({ ok: true, task: { status: 'done' } });
    expect(shareModes).toEqual(['share']);
  });
});
