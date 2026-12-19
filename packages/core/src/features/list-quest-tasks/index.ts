import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import {
  listQuestTasksForQuest,
  readQuestsListing,
} from '../../data-access/quests';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import { resolveHandlesToPeople } from '../mention-people';
import type { QuestListingRecord } from '../../space-quests/server/list-quests-read';
import type { QuestTaskRecord } from '../../space-quests/types';
import type {
  QuestTaskActivityKind,
  QuestTaskStatus,
  QuestTaskType,
} from '../../space-quests/constants';

export type ListQuestTasksInput = {
  spaceSlug: string;
  questSlug: string;
  /** Milestone `order` from the quest. */
  milestone?: number;
  status?: QuestTaskStatus;
  type?: QuestTaskType;
  /** Case-insensitive text found in the task title. */
  query?: string;
  /** Profile slug (`handle` of `hypha_list_members`). */
  assignee?: string;
  paging: { offset: number; limit: number };
};

export type QuestTaskSummary = {
  slug: string;
  status: QuestTaskStatus;
  type: QuestTaskType;
  milestoneOrder: number | null;
  title: string;
  assignees: string[];
  checklist: { done: number; total: number };
};

export type QuestTaskItem = {
  slug: string;
  status: QuestTaskStatus;
  type: QuestTaskType;
  milestoneOrder: number | null;
  milestoneName: string | null;
  title: string;
  description: string;
  assignees: string[];
  checklist: { text: string; done: boolean }[];
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
};

export type QuestTaskActivityItem = {
  kind: QuestTaskActivityKind;
  actorName: string;
  from: string | null;
  to: string | null;
  assigneeName: string | null;
  createdAt: string;
};

export type QuestTaskDetail = QuestTaskItem & {
  activity: QuestTaskActivityItem[];
};

export type ListQuestTasksData = {
  spaceSlug: string;
  questSlug: string;
  items: QuestTaskItem[];
  total: number;
  asOf: string;
};

type MilestoneRef = { order: number; name: string };

export function milestoneByTaskId(
  quest: Pick<QuestListingRecord, 'milestones'>,
): Map<number, MilestoneRef> {
  return new Map(
    quest.milestones.map((milestone) => [
      milestone.id,
      { order: milestone.order, name: milestone.name },
    ]),
  );
}

export function presentQuestTaskItem(
  task: QuestTaskRecord,
  milestones: ReadonlyMap<number, MilestoneRef>,
): QuestTaskItem {
  const milestone = milestones.get(task.milestoneId) ?? null;
  return {
    slug: task.slug,
    status: task.status,
    type: task.type,
    milestoneOrder: milestone?.order ?? null,
    milestoneName: milestone?.name ?? null,
    title: task.title,
    description: task.description,
    assignees: task.assignees.map((assignee) => assignee.name),
    checklist: task.checklist.map((item) => ({
      text: item.text,
      done: item.done,
    })),
    createdByName: task.createdByName,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

export function presentQuestTaskSummary(
  task: QuestTaskRecord,
  milestones: ReadonlyMap<number, MilestoneRef>,
): QuestTaskSummary {
  const item = presentQuestTaskItem(task, milestones);
  const done = item.checklist.filter((entry) => entry.done).length;
  return {
    slug: item.slug,
    status: item.status,
    type: item.type,
    milestoneOrder: item.milestoneOrder,
    title: item.title,
    assignees: item.assignees,
    checklist: { done, total: item.checklist.length },
  };
}

export function presentQuestTaskDetail(
  task: QuestTaskRecord,
  milestones: ReadonlyMap<number, MilestoneRef>,
): QuestTaskDetail {
  return {
    ...presentQuestTaskItem(task, milestones),
    activity: task.activity.map((entry) => ({
      kind: entry.kind,
      actorName: entry.actorName,
      from: entry.from ?? null,
      to: entry.to ?? null,
      assigneeName: entry.assigneeName ?? null,
      createdAt: entry.createdAt,
    })),
  };
}

/**
 * The space and one of its quests the caller may see, or a failure. The listing is scoped to
 * the checked space; a slug of another space is `not_found`.
 */
export async function loadVisibleQuest(
  ctx: ReadCtx,
  spaceSlug: string,
  questSlug: string,
): Promise<
  | {
      ok: true;
      space: { id: number; slug: string; web3SpaceId: number | null };
      quest: QuestListingRecord;
    }
  | Failure
> {
  const host = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
  if (!host) return failure('not_found', 'Space not found');

  const decision = await decideSpaceAccess(host, ctx, {
    publicData: 'open',
  });
  if (decision.outcome === 'none') {
    return decision.failure.code === 'access_check_failed'
      ? decision.failure
      : failure('not_found', 'Space not found');
  }

  const listing = await readQuestsListing(ctx, {
    spaceId: host.id,
    slug: questSlug,
    includeArchived: true,
    offset: 0,
    limit: 1,
  });
  const quest = listing.items[0];
  if (!quest || quest.slug !== questSlug) {
    return failure('not_found', 'Quest not found');
  }
  return {
    ok: true,
    space: {
      id: host.id,
      slug: host.slug,
      web3SpaceId:
        typeof host.web3SpaceId === 'number' ? host.web3SpaceId : null,
    },
    quest,
  };
}

/**
 * Feature function "list quest tasks": the tasks of one quest of one space. Access matches
 * `getQuest`. Filters are applied after the load; paging is of the filtered set. Nothing is
 * written. Person ids, avatars and chat rooms are never returned.
 */
export async function listQuestTasks(
  input: ListQuestTasksInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: ListQuestTasksData } | Failure> {
  try {
    const loaded = await loadVisibleQuest(
      ctx,
      input.spaceSlug,
      input.questSlug,
    );
    if (!loaded.ok) return loaded;

    const limit = Math.min(Math.max(Math.trunc(input.paging.limit), 1), 50);
    const offset = Math.max(Math.trunc(input.paging.offset), 0);

    let assigneeId: number | undefined;
    if (input.assignee !== undefined) {
      const resolved = await resolveHandlesToPeople(ctx, {
        web3SpaceId: loaded.space.web3SpaceId,
        slugs: [input.assignee],
        field: 'assignees',
      });
      if (!resolved.ok) return resolved;
      const person = resolved.people[0];
      if (!person) {
        return failure(
          'invalid_input',
          'That person is not a member or delegate of this space. Use a handle from hypha_list_members.',
          { field: 'assignees' },
        );
      }
      assigneeId = person.id;
    }

    const tasks = await listQuestTasksForQuest(ctx, {
      questId: loaded.quest.id,
    });
    const milestones = milestoneByTaskId(loaded.quest);
    const query = input.query?.trim().toLowerCase() ?? '';
    const filtered = tasks.filter((task) => {
      const milestone = milestones.get(task.milestoneId);
      if (
        input.milestone !== undefined &&
        milestone?.order !== input.milestone
      ) {
        return false;
      }
      if (input.status !== undefined && task.status !== input.status) {
        return false;
      }
      if (input.type !== undefined && task.type !== input.type) {
        return false;
      }
      if (query && !task.title.toLowerCase().includes(query)) {
        return false;
      }
      if (assigneeId !== undefined && !task.assigneeIds.includes(assigneeId)) {
        return false;
      }
      return true;
    });

    return {
      ok: true,
      data: {
        spaceSlug: loaded.space.slug,
        questSlug: loaded.quest.slug,
        items: filtered
          .slice(offset, offset + limit)
          .map((task) => presentQuestTaskItem(task, milestones)),
        total: filtered.length,
        asOf: new Date().toISOString(),
      },
    };
  } catch (error) {
    console.error('[features] list quest tasks failed', error);
    return failure(
      'access_check_failed',
      'The quest tasks could not be read right now.',
    );
  }
}
