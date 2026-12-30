import { asc, desc, eq, inArray } from 'drizzle-orm';
import {
  people,
  spaceQuestTaskActivity,
  spaceQuestTaskAssignees,
  spaceQuestTaskChecklistItems,
  spaceQuestTasks,
  type SpaceQuestTask,
  type SpaceQuestTaskActivity,
  type SpaceQuestTaskAssignee,
  type SpaceQuestTaskChecklistItem,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import {
  isQuestTaskActivityKind,
  isQuestTaskStatus,
  isQuestTaskType,
} from '../constants';
import type {
  QuestTaskActivityRecord,
  QuestTaskAssigneeRecord,
  QuestTaskChecklistItemRecord,
  QuestTaskRecord,
} from '../types';
import type { SpaceTaskBoardTask } from '../task-board';

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function personLabel(person: {
  name?: string | null;
  surname?: string | null;
  nickname?: string | null;
}): string {
  const full = [person.name, person.surname].filter(Boolean).join(' ').trim();
  return full || person.nickname?.trim() || 'Member';
}

type PersonProfile = {
  id: number;
  name: string;
  avatarUrl: string | null;
};

async function loadPersonProfiles(
  ids: Iterable<number | null | undefined>,
  db: DbConfig['db'],
): Promise<Map<number, PersonProfile>> {
  const unique = [
    ...new Set(
      [...ids].filter((id): id is number => typeof id === 'number' && id > 0),
    ),
  ];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({
      id: people.id,
      name: people.name,
      surname: people.surname,
      nickname: people.nickname,
      avatarUrl: people.avatarUrl,
    })
    .from(people)
    .where(inArray(people.id, unique));
  return new Map(
    rows.map((row) => [
      row.id,
      {
        id: row.id,
        name: personLabel(row),
        avatarUrl: row.avatarUrl ?? null,
      },
    ]),
  );
}

function groupAssigneesByTask(
  rows: readonly SpaceQuestTaskAssignee[],
  profiles: ReadonlyMap<number, PersonProfile>,
): Map<number, QuestTaskAssigneeRecord[]> {
  const byTask = new Map<number, QuestTaskAssigneeRecord[]>();
  for (const row of rows) {
    const profile = profiles.get(row.personId);
    const list = byTask.get(row.taskId) ?? [];
    list.push({
      personId: row.personId,
      name: profile?.name || 'Member',
      avatarUrl: profile?.avatarUrl ?? null,
    });
    byTask.set(row.taskId, list);
  }
  return byTask;
}

function mapChecklistItem(
  row: SpaceQuestTaskChecklistItem,
): QuestTaskChecklistItemRecord {
  return {
    id: row.id,
    text: row.text,
    done: row.done === true,
    order: row.order,
  };
}

function mapActivity(
  row: SpaceQuestTaskActivity,
  profiles: ReadonlyMap<number, PersonProfile>,
): QuestTaskActivityRecord {
  const actor = row.actorPersonId ? profiles.get(row.actorPersonId) : undefined;
  return {
    id: row.id,
    taskId: row.taskId,
    actorId: row.actorPersonId ?? null,
    actorName: actor?.name || row.actorName,
    actorAvatarUrl: actor?.avatarUrl ?? null,
    kind: isQuestTaskActivityKind(row.kind) ? row.kind : 'created',
    from: row.fromValue ?? null,
    to: row.toValue ?? null,
    assigneeId: row.assigneePersonId ?? null,
    assigneeName: row.assigneeName ?? null,
    createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
  };
}

function mapTask(
  row: SpaceQuestTask,
  extras: {
    assignees: QuestTaskAssigneeRecord[];
    checklist: QuestTaskChecklistItemRecord[];
    activity: QuestTaskActivityRecord[];
    createdBy: PersonProfile | null;
  },
): QuestTaskRecord {
  return {
    id: row.id,
    questId: row.questId,
    milestoneId: row.milestoneId,
    slug: row.slug,
    title: row.title,
    description: row.description ?? '',
    status: isQuestTaskStatus(row.status) ? row.status : 'todo',
    type: isQuestTaskType(row.type) ? row.type : 'engineering',
    assigneeIds: extras.assignees.map((assignee) => assignee.personId),
    assignees: extras.assignees,
    checklist: extras.checklist,
    activity: extras.activity,
    createdByPersonId: row.createdByPersonId ?? null,
    createdByName: extras.createdBy?.name || row.createdByName || null,
    createdByAvatarUrl: extras.createdBy?.avatarUrl ?? null,
    chatRoomId:
      row.chatRoomId && !row.chatRoomId.startsWith('provisioning:')
        ? row.chatRoomId
        : null,
    messageCount: Math.max(0, row.messageCount ?? 0),
    createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
    updatedAt: toIso(row.updatedAt) ?? new Date().toISOString(),
  };
}

export async function listQuestTasksForQuest(
  { questId }: { questId: number },
  { db }: DbConfig,
): Promise<QuestTaskRecord[]> {
  const taskRows = await db
    .select()
    .from(spaceQuestTasks)
    .where(eq(spaceQuestTasks.questId, questId))
    .orderBy(asc(spaceQuestTasks.id));
  if (taskRows.length === 0) return [];

  const taskIds = taskRows.map((row) => row.id);
  const [assigneeRows, checklistRows, activityRows] = await Promise.all([
    db
      .select()
      .from(spaceQuestTaskAssignees)
      .where(inArray(spaceQuestTaskAssignees.taskId, taskIds)),
    db
      .select()
      .from(spaceQuestTaskChecklistItems)
      .where(inArray(spaceQuestTaskChecklistItems.taskId, taskIds))
      .orderBy(asc(spaceQuestTaskChecklistItems.order)),
    db
      .select()
      .from(spaceQuestTaskActivity)
      .where(inArray(spaceQuestTaskActivity.taskId, taskIds))
      .orderBy(
        desc(spaceQuestTaskActivity.createdAt),
        desc(spaceQuestTaskActivity.id),
      ),
  ]);

  const personIds = [
    ...taskRows.map((row) => row.createdByPersonId),
    ...assigneeRows.map((row) => row.personId),
    ...activityRows.map((row) => row.actorPersonId),
    ...activityRows.map((row) => row.assigneePersonId),
  ];
  const profiles = await loadPersonProfiles(personIds, db);

  const assigneesByTask = groupAssigneesByTask(assigneeRows, profiles);

  const checklistByTask = new Map<number, QuestTaskChecklistItemRecord[]>();
  for (const row of checklistRows) {
    const list = checklistByTask.get(row.taskId) ?? [];
    list.push(mapChecklistItem(row));
    checklistByTask.set(row.taskId, list);
  }

  const activityByTask = new Map<number, QuestTaskActivityRecord[]>();
  for (const row of activityRows) {
    const list = activityByTask.get(row.taskId) ?? [];
    list.push(mapActivity(row, profiles));
    activityByTask.set(row.taskId, list);
  }

  return taskRows.map((row) =>
    mapTask(row, {
      assignees: assigneesByTask.get(row.id) ?? [],
      checklist: checklistByTask.get(row.id) ?? [],
      activity: activityByTask.get(row.id) ?? [],
      createdBy: row.createdByPersonId
        ? profiles.get(row.createdByPersonId) ?? null
        : null,
    }),
  );
}

/**
 * Card fields of the tasks of several quests, in one read. Checklists,
 * descriptions and activity stay with the task page.
 */
export async function listSpaceTaskBoardTasks(
  { questIds }: { questIds: readonly number[] },
  { db }: DbConfig,
): Promise<SpaceTaskBoardTask[]> {
  if (questIds.length === 0) return [];
  const taskRows = await db
    .select({
      id: spaceQuestTasks.id,
      questId: spaceQuestTasks.questId,
      milestoneId: spaceQuestTasks.milestoneId,
      slug: spaceQuestTasks.slug,
      title: spaceQuestTasks.title,
      status: spaceQuestTasks.status,
      type: spaceQuestTasks.type,
      messageCount: spaceQuestTasks.messageCount,
    })
    .from(spaceQuestTasks)
    .where(inArray(spaceQuestTasks.questId, [...questIds]))
    .orderBy(asc(spaceQuestTasks.id));
  if (taskRows.length === 0) return [];

  const assigneeRows = await db
    .select()
    .from(spaceQuestTaskAssignees)
    .where(
      inArray(
        spaceQuestTaskAssignees.taskId,
        taskRows.map((row) => row.id),
      ),
    );
  const profiles = await loadPersonProfiles(
    assigneeRows.map((row) => row.personId),
    db,
  );
  const assigneesByTask = groupAssigneesByTask(assigneeRows, profiles);

  return taskRows.map((row) => ({
    ...row,
    status: isQuestTaskStatus(row.status) ? row.status : 'todo',
    type: isQuestTaskType(row.type) ? row.type : 'engineering',
    messageCount: Math.max(0, row.messageCount ?? 0),
    assignees: assigneesByTask.get(row.id) ?? [],
  }));
}

export async function getQuestTaskBySlug(
  { questId, taskSlug }: { questId: number; taskSlug: string },
  { db }: DbConfig,
): Promise<QuestTaskRecord | null> {
  const tasks = await listQuestTasksForQuest({ questId }, { db });
  return tasks.find((task) => task.slug === taskSlug) ?? null;
}

export async function getQuestTaskById(
  { taskId }: { taskId: number },
  { db }: DbConfig,
): Promise<QuestTaskRecord | null> {
  const [row] = await db
    .select()
    .from(spaceQuestTasks)
    .where(eq(spaceQuestTasks.id, taskId))
    .limit(1);
  if (!row) return null;
  const tasks = await listQuestTasksForQuest({ questId: row.questId }, { db });
  return tasks.find((task) => task.id === taskId) ?? null;
}

export async function countQuestTasks(
  { questId }: { questId: number },
  { db }: DbConfig,
): Promise<{ total: number; done: number }> {
  const rows = await db
    .select({ status: spaceQuestTasks.status })
    .from(spaceQuestTasks)
    .where(eq(spaceQuestTasks.questId, questId));
  return {
    total: rows.length,
    done: rows.filter((row) => row.status === 'done').length,
  };
}
