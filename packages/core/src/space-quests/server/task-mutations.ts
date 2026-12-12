import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  matrixUserLinks,
  memberships,
  people,
  spaceQuestTaskActivity,
  spaceQuestTaskAssignees,
  spaceQuestTaskChecklistItems,
  spaceQuestTasks,
  spaceQuests,
  spaces,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { readSpaceRoster } from '../../access/chain-reads';
import {
  getMatrixBotAsToken,
  getMatrixHomeserverUrl,
  matrixCreateRoom,
  matrixInviteUser,
} from '../../matrix/server/matrix-http-client';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import type { QuestTaskStatus } from '../constants';
import { canEditQuestTasks } from '../detail-sections';
import { QUEST_TASK_STATUS_LABELS } from '../task-display';
import { slugifyQuestName } from '../markdown';
import { offRosterQuestPersonIds } from '../roster';
import type { QuestTaskRecord } from '../types';
import {
  hasDuplicateChecklistItemIds,
  type schemaCreateQuestTask,
  type schemaPatchQuestTask,
} from '../validation';
import type { z } from 'zod';
import { isUniqueViolation } from '../../common/server/unique-violation';
import { getSpaceQuestBySlug } from './queries';
import { listQuestTasksForQuest } from './task-queries';
import type { SpaceQuestWriteError } from './mutations';

const TASK_SLUG_UNIQUE = 'space_quest_tasks_quest_slug_unique';

export type QuestTaskWriteFailureReason =
  | 'milestone'
  | 'assignees'
  | 'roster_unavailable';

export type QuestTaskWriteResult =
  | { ok: true; task: QuestTaskRecord }
  | {
      ok: false;
      error: SpaceQuestWriteError;
      reason?: QuestTaskWriteFailureReason;
    };

export type QuestTaskAssigneeGuardResult =
  | null
  | { error: 'not_found' }
  | {
      error: 'invalid_input';
      reason: Extract<
        QuestTaskWriteFailureReason,
        'assignees' | 'roster_unavailable'
      >;
    };

type Actor = {
  id?: number | null;
  name?: string | null;
  avatarUrl?: string | null;
};

function actorName(actor: Actor | null | undefined): string {
  return actor?.name?.trim() || 'Space Member';
}

async function resolveUniqueTaskSlug(
  questId: number,
  title: string,
  db: DbConfig['db'],
): Promise<string> {
  const base = slugifyQuestName(title);
  const existing = await db
    .select({ slug: spaceQuestTasks.slug })
    .from(spaceQuestTasks)
    .where(eq(spaceQuestTasks.questId, questId));
  const taken = new Set(existing.map((row) => row.slug.toLowerCase()));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 100; i += 1) {
    const candidate = `${base}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${Date.now().toString(36).slice(-4)}`;
}

/**
 * Newly assigned quest-task people must belong to `quest.spaceId` as a direct
 * member or as a space delegate. Membership rows cover the DB roster; the chain
 * roster covers on-chain members and delegates. When the chain cannot be read,
 * remaining unknown IDs are `roster_unavailable` rather than a false "not a
 * member" refusal.
 */
export async function assertAssigneeIdsAreSpaceMembers({
  spaceId,
  personIds,
  db,
}: {
  spaceId: number;
  personIds: number[];
  db: DbConfig['db'];
}): Promise<QuestTaskAssigneeGuardResult> {
  if (offRosterQuestPersonIds(personIds, new Set()).length === 0) return null;

  const [space] = await db
    .select({
      id: spaces.id,
      web3SpaceId: spaces.web3SpaceId,
    })
    .from(spaces)
    .where(eq(spaces.id, spaceId))
    .limit(1);
  if (!space) return { error: 'not_found' };

  const rosterIds = new Set<number>();
  const membershipRows = await db
    .select({ personId: memberships.personId })
    .from(memberships)
    .where(eq(memberships.spaceId, spaceId));
  for (const row of membershipRows) {
    rosterIds.add(row.personId);
  }

  let chainRosterFailed = false;
  const web3SpaceId =
    typeof space.web3SpaceId === 'number' ? space.web3SpaceId : null;
  if (web3SpaceId != null) {
    try {
      const chain = await readSpaceRoster(web3SpaceId);
      const addresses = [
        ...new Set([...chain.members, ...chain.delegates]),
      ].map((address) => address.toUpperCase());
      if (addresses.length > 0) {
        const peopleRows = await db
          .select({ id: people.id })
          .from(people)
          .where(inArray(sql`upper(${people.address})`, addresses));
        for (const row of peopleRows) {
          rosterIds.add(row.id);
        }
      }
    } catch (error) {
      chainRosterFailed = true;
      console.warn(
        '[space-quest-tasks] space roster lookup skipped:',
        error instanceof Error ? error.message : error,
      );
    }
  }

  if (offRosterQuestPersonIds(personIds, rosterIds).length === 0) return null;
  if (chainRosterFailed) {
    return { error: 'invalid_input', reason: 'roster_unavailable' };
  }
  return { error: 'invalid_input', reason: 'assignees' };
}

async function personProfiles(
  ids: number[],
  db: DbConfig['db'],
): Promise<Map<number, { name: string; avatarUrl: string | null }>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      id: people.id,
      name: people.name,
      surname: people.surname,
      nickname: people.nickname,
      avatarUrl: people.avatarUrl,
    })
    .from(people)
    .where(inArray(people.id, ids));
  return new Map(
    rows.map((row) => [
      row.id,
      {
        name:
          [row.name, row.surname].filter(Boolean).join(' ').trim() ||
          row.nickname?.trim() ||
          'Member',
        avatarUrl: row.avatarUrl ?? null,
      },
    ]),
  );
}

async function matrixUserIdsForPeople(
  personIds: number[],
  db: DbConfig['db'],
): Promise<Set<string>> {
  if (personIds.length === 0) return new Set();
  const personRows = await db
    .select({ sub: people.sub })
    .from(people)
    .where(inArray(people.id, personIds));
  const subs = personRows
    .map((row) => row.sub?.trim())
    .filter((sub): sub is string => Boolean(sub));
  if (subs.length === 0) return new Set();
  const links = await db
    .select({ matrixUserId: matrixUserLinks.matrixUserId })
    .from(matrixUserLinks)
    .where(inArray(matrixUserLinks.privyUserId, subs));
  return new Set(
    links
      .map((link) => link.matrixUserId?.trim())
      .filter((mxid): mxid is string => Boolean(mxid)),
  );
}

export async function provisionTaskChannel({
  taskId,
  title,
  memberPersonIds,
  db,
}: {
  taskId: number;
  title: string;
  memberPersonIds: number[];
  db: DbConfig['db'];
}): Promise<string | null> {
  const homeserver = getMatrixHomeserverUrl();
  const botToken = getMatrixBotAsToken();
  if (!homeserver || !botToken) return null;
  try {
    const roomId = await matrixCreateRoom(
      title,
      botToken,
      homeserver,
      HYPHA_ROOM_TYPES.questTask,
    );
    const claimed = (await db
      .update(spaceQuestTasks)
      .set({ chatRoomId: roomId, updatedAt: new Date() })
      .where(
        and(eq(spaceQuestTasks.id, taskId), isNull(spaceQuestTasks.chatRoomId)),
      )
      .returning()) as Array<{ id: number }>;
    if (claimed[0]?.id) {
      try {
        const mxids = await matrixUserIdsForPeople(memberPersonIds, db);
        for (const mxid of mxids) {
          await matrixInviteUser(roomId, mxid, botToken, homeserver).catch(
            () => undefined,
          );
        }
      } catch (error) {
        console.warn(
          '[space-quest-tasks] Matrix member lookup skipped:',
          error instanceof Error ? error.message : error,
        );
      }
      return roomId;
    }
    const [existing] = await db
      .select({ chatRoomId: spaceQuestTasks.chatRoomId })
      .from(spaceQuestTasks)
      .where(eq(spaceQuestTasks.id, taskId))
      .limit(1);
    return existing?.chatRoomId ?? null;
  } catch (error) {
    console.warn(
      '[space-quest-tasks] Matrix task channel provisioning skipped:',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

async function insertActivity(
  db: DbConfig['db'],
  values: {
    taskId: number;
    actorPersonId: number | null;
    actorName: string;
    kind: 'created' | 'assigned' | 'status_changed';
    fromValue?: string | null;
    toValue?: string | null;
    assigneePersonId?: number | null;
    assigneeName?: string | null;
  },
) {
  await db.insert(spaceQuestTaskActivity).values({
    taskId: values.taskId,
    actorPersonId: values.actorPersonId,
    actorName: values.actorName,
    kind: values.kind,
    fromValue: values.fromValue ?? null,
    toValue: values.toValue ?? null,
    assigneePersonId: values.assigneePersonId ?? null,
    assigneeName: values.assigneeName ?? null,
  });
}

async function replaceAssigneesUnlocked({
  db,
  taskId,
  assigneeIds,
  actor,
  logAssigned,
}: {
  db: DbConfig['db'];
  taskId: number;
  assigneeIds: number[];
  actor: Actor;
  logAssigned: boolean;
}) {
  const uniqueIds = [...new Set(assigneeIds.filter((id) => id > 0))];
  const current = await db
    .select({ personId: spaceQuestTaskAssignees.personId })
    .from(spaceQuestTaskAssignees)
    .where(eq(spaceQuestTaskAssignees.taskId, taskId));
  const currentIds = new Set(current.map((row) => row.personId));
  const nextIds = new Set(uniqueIds);
  const added = uniqueIds.filter((id) => !currentIds.has(id));
  const removed = [...currentIds].filter((id) => !nextIds.has(id));

  if (removed.length > 0) {
    await db
      .delete(spaceQuestTaskAssignees)
      .where(
        and(
          eq(spaceQuestTaskAssignees.taskId, taskId),
          inArray(spaceQuestTaskAssignees.personId, removed),
        ),
      );
  }
  if (added.length > 0) {
    await db.insert(spaceQuestTaskAssignees).values(
      added.map((personId) => ({
        taskId,
        personId,
      })),
    );
    if (logAssigned) {
      const profiles = await personProfiles(added, db);
      for (const personId of added) {
        await insertActivity(db, {
          taskId,
          actorPersonId: actor.id ?? null,
          actorName: actorName(actor),
          kind: 'assigned',
          assigneePersonId: personId,
          assigneeName: profiles.get(personId)?.name || 'Member',
        });
      }
    }
  }
}

async function replaceChecklistUnlocked({
  db,
  taskId,
  items,
}: {
  db: DbConfig['db'];
  taskId: number;
  items: Array<{ id?: number; text: string; done?: boolean; order?: number }>;
}) {
  const cleaned = items
    .map((item, index) => ({
      id: item.id,
      text: item.text.trim(),
      done: item.done === true,
      order: item.order ?? index + 1,
    }))
    .filter((item) => item.text.length > 0);
  if (hasDuplicateChecklistItemIds(cleaned)) {
    throw new Error('duplicate checklist ids');
  }
  const owned = await db
    .select({ id: spaceQuestTaskChecklistItems.id })
    .from(spaceQuestTaskChecklistItems)
    .where(eq(spaceQuestTaskChecklistItems.taskId, taskId));
  const ownedIds = new Set(owned.map((row) => row.id));
  const incomingIds = new Set(
    cleaned
      .map((item) => item.id)
      .filter((id): id is number => typeof id === 'number' && ownedIds.has(id)),
  );
  const toDelete = [...ownedIds].filter((id) => !incomingIds.has(id));
  if (toDelete.length > 0) {
    await db
      .delete(spaceQuestTaskChecklistItems)
      .where(inArray(spaceQuestTaskChecklistItems.id, toDelete));
  }
  for (const [index, item] of cleaned.entries()) {
    const order = index + 1;
    if (item.id && ownedIds.has(item.id)) {
      await db
        .update(spaceQuestTaskChecklistItems)
        .set({
          text: item.text,
          done: item.done,
          order,
          updatedAt: new Date(),
        })
        .where(eq(spaceQuestTaskChecklistItems.id, item.id));
    } else {
      await db.insert(spaceQuestTaskChecklistItems).values({
        taskId,
        text: item.text,
        done: item.done,
        order,
      });
    }
  }
}

export async function insertDraftTasksForMilestones({
  questId,
  milestones,
  actor,
  db,
}: {
  questId: number;
  milestones: Array<{
    id: number;
    order?: number;
    tasks?: Array<{
      title: string;
      type?: string;
      description?: string;
      status?: string;
      assigneePersonId?: number | null;
    }>;
  }>;
  actor: Actor;
  db: DbConfig['db'];
}): Promise<void> {
  for (const milestone of milestones) {
    const tasks = milestone.tasks ?? [];
    for (const draft of tasks) {
      const title = draft.title.trim();
      if (!title) continue;
      let created: typeof spaceQuestTasks.$inferSelect | undefined;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        try {
          const slug = await resolveUniqueTaskSlug(questId, title, db);
          const [row] = await db
            .insert(spaceQuestTasks)
            .values({
              questId,
              milestoneId: milestone.id,
              slug,
              title,
              description: draft.description?.trim() || '',
              status:
                draft.status === 'todo' ||
                draft.status === 'in_progress' ||
                draft.status === 'in_review' ||
                draft.status === 'done'
                  ? draft.status
                  : 'todo',
              type:
                draft.type === 'design' ||
                draft.type === 'engineering' ||
                draft.type === 'research' ||
                draft.type === 'content' ||
                draft.type === 'qa' ||
                draft.type === 'ops'
                  ? draft.type
                  : 'engineering',
              createdByPersonId: actor.id ?? null,
              createdByName: actorName(actor),
            })
            .returning();
          created = row;
          break;
        } catch (error) {
          if (!isUniqueViolation(error, TASK_SLUG_UNIQUE)) throw error;
        }
      }
      if (!created) continue;
      await insertActivity(db, {
        taskId: created.id,
        actorPersonId: actor.id ?? null,
        actorName: actorName(actor),
        kind: 'created',
        toValue: `M${milestone.order ?? milestone.id}`,
      });
      if (draft.assigneePersonId && draft.assigneePersonId > 0) {
        await replaceAssigneesUnlocked({
          db,
          taskId: created.id,
          assigneeIds: [draft.assigneePersonId],
          actor,
          logAssigned: true,
        });
      }
    }
  }
}

export async function createQuestTask(
  {
    spaceSlug,
    questSlug,
    input,
    actor,
  }: {
    spaceSlug: string;
    questSlug: string;
    input: z.infer<typeof schemaCreateQuestTask>;
    actor: Actor;
  },
  { db }: DbConfig,
): Promise<QuestTaskWriteResult> {
  const quest = await getSpaceQuestBySlug({ spaceSlug, questSlug }, { db });
  if (!quest) return { ok: false, error: 'not_found' };
  if (!canEditQuestTasks(actor, quest)) {
    return {
      ok: false,
      error: quest.status === 'archived' ? 'archived' : 'forbidden',
    };
  }
  const milestone = quest.milestones.find(
    (item) => item.id === input.milestoneId,
  );
  if (!milestone) {
    return { ok: false, error: 'invalid_input', reason: 'milestone' };
  }

  const assigneeError = await assertAssigneeIdsAreSpaceMembers({
    spaceId: quest.spaceId,
    personIds: input.assigneeIds ?? [],
    db,
  });
  if (assigneeError) return { ok: false, ...assigneeError };

  let created: QuestTaskWriteResult | null = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      created = await db.transaction(async (tx) => {
        const conn = tx as DbConfig['db'];
        const [lockedQuest] = await tx
          .select({
            id: spaceQuests.id,
            status: spaceQuests.status,
          })
          .from(spaceQuests)
          .where(eq(spaceQuests.id, quest.id))
          .for('share');
        if (!lockedQuest) return { ok: false as const, error: 'not_found' };
        if (lockedQuest.status === 'archived') {
          return { ok: false as const, error: 'archived' };
        }
        if (
          lockedQuest.status !== 'active' &&
          lockedQuest.status !== 'paused'
        ) {
          return { ok: false as const, error: 'not_active' };
        }

        const slug = await resolveUniqueTaskSlug(quest.id, input.title, conn);
        const [row] = await tx
          .insert(spaceQuestTasks)
          .values({
            questId: quest.id,
            milestoneId: input.milestoneId,
            slug,
            title: input.title.trim(),
            description: input.description?.trim() || '',
            status: input.status ?? 'todo',
            type: input.type ?? 'engineering',
            createdByPersonId: actor.id ?? null,
            createdByName: actorName(actor),
          })
          .returning();
        if (!row) return { ok: false as const, error: 'invalid_input' };

        await insertActivity(conn, {
          taskId: row.id,
          actorPersonId: actor.id ?? null,
          actorName: actorName(actor),
          kind: 'created',
          toValue: `M${milestone.order}`,
        });

        if ((input.assigneeIds ?? []).length > 0) {
          await replaceAssigneesUnlocked({
            db: conn,
            taskId: row.id,
            assigneeIds: input.assigneeIds ?? [],
            actor,
            logAssigned: true,
          });
        }
        if ((input.checklist ?? []).length > 0) {
          await replaceChecklistUnlocked({
            db: conn,
            taskId: row.id,
            items: input.checklist ?? [],
          });
        }

        const task = (
          await listQuestTasksForQuest({ questId: quest.id }, { db: conn })
        ).find((item) => item.id === row.id);
        if (!task) {
          throw new Error('quest task readback failed');
        }
        return { ok: true as const, task };
      });
      break;
    } catch (error) {
      if (!isUniqueViolation(error, TASK_SLUG_UNIQUE)) throw error;
    }
  }
  if (!created) return { ok: false, error: 'invalid_input' };
  if (!created.ok) return created;

  const inviteIds = [
    ...(typeof actor.id === 'number' ? [actor.id] : []),
    ...(input.assigneeIds ?? []),
    quest.leadPersonId,
    ...quest.members.map((member) => member.personId),
  ].filter((id): id is number => typeof id === 'number' && id > 0);
  void provisionTaskChannel({
    taskId: created.task.id,
    title: created.task.title,
    memberPersonIds: inviteIds,
    db,
  });

  return created;
}

export async function updateQuestTask(
  {
    spaceSlug,
    questSlug,
    taskSlug,
    patch,
    actor,
  }: {
    spaceSlug: string;
    questSlug: string;
    taskSlug: string;
    patch: z.infer<typeof schemaPatchQuestTask>;
    actor: Actor;
  },
  { db }: DbConfig,
): Promise<QuestTaskWriteResult> {
  const quest = await getSpaceQuestBySlug({ spaceSlug, questSlug }, { db });
  if (!quest) return { ok: false, error: 'not_found' };
  if (!canEditQuestTasks(actor, quest)) {
    return {
      ok: false,
      error: quest.status === 'archived' ? 'archived' : 'forbidden',
    };
  }
  const current = quest.tasks.find((task) => task.slug === taskSlug);
  if (!current) return { ok: false, error: 'not_found' };

  if (patch.milestoneId != null) {
    const milestone = quest.milestones.find(
      (item) => item.id === patch.milestoneId,
    );
    if (!milestone) {
      return { ok: false, error: 'invalid_input', reason: 'milestone' };
    }
  }
  if (patch.assigneeIds) {
    const assigneeError = await assertAssigneeIdsAreSpaceMembers({
      spaceId: quest.spaceId,
      personIds: patch.assigneeIds,
      db,
    });
    if (assigneeError) return { ok: false, ...assigneeError };
  }

  return db.transaction(async (tx) => {
    const conn = tx as DbConfig['db'];
    const [lockedQuest] = await tx
      .select({
        id: spaceQuests.id,
        status: spaceQuests.status,
      })
      .from(spaceQuests)
      .where(eq(spaceQuests.id, quest.id))
      .for('share');
    if (!lockedQuest) return { ok: false as const, error: 'not_found' };
    if (lockedQuest.status === 'archived') {
      return { ok: false as const, error: 'archived' };
    }
    if (lockedQuest.status !== 'active' && lockedQuest.status !== 'paused') {
      return { ok: false as const, error: 'not_active' };
    }

    const [locked] = await tx
      .select()
      .from(spaceQuestTasks)
      .where(eq(spaceQuestTasks.id, current.id))
      .limit(1)
      .for('update');
    if (!locked) return { ok: false as const, error: 'not_found' };

    const nextStatus = patch.status;
    const statusChanged = nextStatus != null && nextStatus !== locked.status;

    const fields: Partial<typeof spaceQuestTasks.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (patch.title != null) fields.title = patch.title.trim();
    if (patch.description != null) fields.description = patch.description;
    if (patch.milestoneId != null) fields.milestoneId = patch.milestoneId;
    if (nextStatus != null) fields.status = nextStatus;
    if (patch.type != null) fields.type = patch.type;

    await tx
      .update(spaceQuestTasks)
      .set(fields)
      .where(eq(spaceQuestTasks.id, current.id));

    if (statusChanged && nextStatus) {
      await insertActivity(conn, {
        taskId: current.id,
        actorPersonId: actor.id ?? null,
        actorName: actorName(actor),
        kind: 'status_changed',
        fromValue: locked.status,
        toValue: nextStatus,
      });
    }

    if (patch.assigneeIds) {
      await replaceAssigneesUnlocked({
        db: conn,
        taskId: current.id,
        assigneeIds: patch.assigneeIds,
        actor,
        logAssigned: true,
      });
    }
    if (patch.checklist) {
      await replaceChecklistUnlocked({
        db: conn,
        taskId: current.id,
        items: patch.checklist,
      });
    }

    const task = (
      await listQuestTasksForQuest({ questId: quest.id }, { db: conn })
    ).find((item) => item.id === current.id);
    return task
      ? { ok: true as const, task }
      : { ok: false as const, error: 'not_found' };
  });
}

export function questTaskStatusChangedLabel(
  from: QuestTaskStatus,
  to: QuestTaskStatus,
): { from: string; to: string } {
  return {
    from: QUEST_TASK_STATUS_LABELS[from],
    to: QUEST_TASK_STATUS_LABELS[to],
  };
}

export async function ensureQuestTaskChatRoom(
  {
    spaceSlug,
    questSlug,
    taskSlug,
  }: {
    spaceSlug: string;
    questSlug: string;
    taskSlug: string;
  },
  { db }: DbConfig,
): Promise<string | null> {
  const quest = await getSpaceQuestBySlug({ spaceSlug, questSlug }, { db });
  if (!quest) return null;
  const task = quest.tasks.find((item) => item.slug === taskSlug);
  if (!task) return null;
  if (task.chatRoomId) return task.chatRoomId;
  const inviteIds = [
    task.createdByPersonId,
    ...task.assigneeIds,
    quest.leadPersonId,
    ...quest.members.map((member) => member.personId),
  ].filter((id): id is number => typeof id === 'number' && id > 0);
  return provisionTaskChannel({
    taskId: task.id,
    title: task.title,
    memberPersonIds: inviteIds,
    db,
  });
}
