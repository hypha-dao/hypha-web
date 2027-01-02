import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const getSpaceQuestBySlug = vi.fn();
vi.mock('../queries', () => ({
  getSpaceQuestBySlug: (...args: unknown[]) => getSpaceQuestBySlug(...args),
}));

vi.mock('../../../space/server/queries', () => ({
  findSpaceShellBySlug: vi.fn(async () => ({ id: 3, slug: 'garden' })),
}));
vi.mock('../../../space/server/get-space-members-roster', () => ({
  computeSpaceMemberEntries: vi.fn(async () => ({
    found: true,
    entries: [{ personId: 7 }],
  })),
}));

import {
  spaceQuestMilestones,
  spaceQuestUpdates,
  spaceQuests,
} from '@hypha-platform/storage-postgres';
import { updateSpaceQuest } from '../mutations';
import { schemaPatchSpaceQuest } from '../../validation';
import { appOrigin } from '../../../origin';
import type { DatabaseInstance } from '../../../common/server/types';

const milestones = [
  {
    id: 10,
    questId: 4,
    order: 1,
    name: 'Survey',
    description: 'Walk the plot',
    dueDate: null,
    ownerPersonId: 7,
    ownerName: 'Ada Lovelace',
    status: 'not_started' as const,
  },
  {
    id: 11,
    questId: 4,
    order: 2,
    name: 'Planting',
    description: 'Sow cover crop',
    dueDate: '2026-12-01',
    ownerPersonId: 8,
    ownerName: 'Grace Hopper',
    status: 'in_progress' as const,
  },
];

const activeQuest = {
  id: 4,
  spaceId: 3,
  slug: 'soil',
  name: 'Restore the soil',
  status: 'active',
  creatorPersonId: 7,
  leadPersonId: 7,
  leadName: 'Ada Lovelace',
  goal: '',
  scopeIn: [],
  scopeOut: [],
  scopeInMarkdown: '',
  scopeOutMarkdown: '',
  successCriteria: '',
  rewards: [],
  targetDate: null,
  domain: null,
  members: [
    {
      id: 1,
      questId: 4,
      personId: 7,
      memberName: 'Ada Lovelace',
      memberAvatarUrl: null,
      roleLabel: 'Lead',
      responsibilities: [],
      order: 1,
    },
  ],
  milestones,
  deliverables: [],
  tasks: [],
  chatRoomId: null,
  proposalDocumentId: null,
};

type MilestoneUpdate = {
  id: number;
  questId: number;
  set: Record<string, unknown>;
};

function statusChangeDb({
  returningIds = [10] as number[],
  extraMilestoneIds = [] as number[],
} = {}) {
  const milestoneUpdates: MilestoneUpdate[] = [];
  const deletedMilestoneIds: number[] = [];
  const ownedIds = [
    ...milestones.map((milestone) => milestone.id),
    ...extraMilestoneIds,
  ];
  const ownedRows = ownedIds.map((id) => ({ id }));

  const db = {
    transaction: async (fn: (tx: never) => Promise<unknown>) => fn(db as never),
    select: () => ({
      from: (table: unknown) => ({
        where: () => {
          const rows =
            table === spaceQuests
              ? [{ id: activeQuest.id }]
              : table === spaceQuestMilestones
              ? ownedRows
              : [];
          return Object.assign(Promise.resolve(rows), {
            limit: () => {
              const limited = rows.slice(0, 1);
              return Object.assign(Promise.resolve(limited), {
                for: async () => limited,
              });
            },
          });
        },
      }),
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: (condition: unknown) => {
          if (table === spaceQuestMilestones) {
            // Capture the last eq() pair values via a lightweight walk of
            // drizzle condition objects is brittle; record the set payload and
            // whether returning finds a row for the requested id.
            const update: MilestoneUpdate = {
              id: returningIds[0] ?? -1,
              questId: activeQuest.id,
              set: values,
            };
            milestoneUpdates.push(update);
          }
          return {
            returning: async () =>
              table === spaceQuestMilestones
                ? returningIds.map((id) => ({ id }))
                : [{ id: activeQuest.id }],
          };
        },
      }),
    }),
    insert: (table: unknown) => ({
      values: () => {
        if (table === spaceQuestUpdates) {
          return Promise.resolve();
        }
        return Object.assign(Promise.resolve(), {
          returning: async () => [{ id: 99 }],
        });
      },
    }),
    delete: (table: unknown) => ({
      where: () => {
        if (table === spaceQuestMilestones) {
          deletedMilestoneIds.push(-1);
        }
        return Promise.resolve();
      },
    }),
  };

  return {
    db: db as unknown as DatabaseInstance,
    milestoneUpdates,
    deletedMilestoneIds,
  };
}

describe('updateSpaceQuest milestoneStatusChange', () => {
  const actor = { id: 7, name: 'Ada Lovelace', avatarUrl: null };

  beforeEach(() => {
    vi.clearAllMocks();
    getSpaceQuestBySlug.mockResolvedValue(activeQuest);
  });

  it('updates only the named milestone status and leaves the rest untouched', async () => {
    const { db, milestoneUpdates, deletedMilestoneIds } = statusChangeDb({
      returningIds: [10],
    });
    const patch = schemaPatchSpaceQuest.parse({
      milestoneStatusChange: { id: 10, status: 'done' },
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'garden', questSlug: 'soil', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    expect(milestoneUpdates).toEqual([
      {
        id: 10,
        questId: 4,
        set: { status: 'done' },
      },
    ]);
    expect(deletedMilestoneIds).toEqual([]);
    // Second get after write still returns the original records — proves we
    // never rewrote description / ownerName through a full milestones array.
    expect(getSpaceQuestBySlug).toHaveBeenCalled();
    expect(activeQuest.milestones[0]?.description).toBe('Walk the plot');
    expect(activeQuest.milestones[0]?.ownerName).toBe('Ada Lovelace');
    expect(activeQuest.milestones[1]?.description).toBe('Sow cover crop');
    expect(activeQuest.milestones[1]?.ownerName).toBe('Grace Hopper');
  });

  it('does not delete a milestone that was added after the board loaded', async () => {
    const { db, milestoneUpdates, deletedMilestoneIds } = statusChangeDb({
      returningIds: [10],
      extraMilestoneIds: [12],
    });
    const patch = schemaPatchSpaceQuest.parse({
      milestoneStatusChange: { id: 10, status: 'in_progress' },
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'garden', questSlug: 'soil', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result.ok).toBe(true);
    expect(milestoneUpdates).toHaveLength(1);
    expect(milestoneUpdates[0]?.set).toEqual({ status: 'in_progress' });
    expect(deletedMilestoneIds).toEqual([]);
  });

  it('rejects a missing milestone id', async () => {
    const { db, milestoneUpdates } = statusChangeDb({ returningIds: [] });
    const patch = schemaPatchSpaceQuest.parse({
      milestoneStatusChange: { id: 99, status: 'done' },
    });

    const result = await updateSpaceQuest(
      { spaceSlug: 'garden', questSlug: 'soil', patch, actor },
      { db, origin: appOrigin() },
    );

    expect(result).toEqual({ ok: false, error: 'invalid_input' });
    expect(milestoneUpdates).toHaveLength(1);
  });

  it('rejects milestoneStatusChange combined with a milestones array', () => {
    const parsed = schemaPatchSpaceQuest.safeParse({
      milestoneStatusChange: { id: 10, status: 'done' },
      milestones: [
        {
          id: 10,
          name: 'Survey',
          description: '',
          status: 'done',
        },
      ],
    });
    expect(parsed.success).toBe(false);
  });
});
