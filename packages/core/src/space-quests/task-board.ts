import {
  QUEST_LIST_FILTERS,
  type QuestListFilter,
  type QuestMilestoneStatus,
  type QuestTaskStatus,
} from './constants';
import { questListBucket } from './proposal-list-status';
import type {
  QuestMilestoneRecord,
  QuestRecord,
  QuestTaskRecord,
} from './types';

/** What one card on the space-wide Task Board shows. */
export type SpaceTaskBoardTask = Pick<
  QuestTaskRecord,
  | 'id'
  | 'questId'
  | 'milestoneId'
  | 'slug'
  | 'title'
  | 'status'
  | 'type'
  | 'assignees'
  | 'messageCount'
>;

/** Milestone fields shown as a card on the space-wide Task Board. */
export type SpaceTaskBoardMilestone = Pick<
  QuestMilestoneRecord,
  | 'id'
  | 'questId'
  | 'order'
  | 'name'
  | 'dueDate'
  | 'status'
  | 'ownerPersonId'
  | 'ownerName'
>;

export type SpaceTaskBoardQuestStatus = Exclude<
  QuestListFilter,
  'completed' | 'rejected'
>;

/** One swimlane: a quest and its tasks and milestones. */
export type SpaceTaskBoardLane = Pick<
  QuestRecord,
  'id' | 'slug' | 'name' | 'leadPersonId' | 'leadName'
> & {
  /** List-bucket status used for swimlane order (active / on voting / paused). */
  status: SpaceTaskBoardQuestStatus;
  /** Stored quest status — used for the same edit checks as the quest page. */
  questStatus: QuestRecord['status'];
  /** Enough for canEditQuestTasks / canChangeMilestoneStatus. */
  members: Array<Pick<QuestRecord['members'][number], 'personId'>>;
  milestones: SpaceTaskBoardMilestone[];
  tasks: SpaceTaskBoardTask[];
};

export type SpaceTaskBoard = {
  spaceSlug: string;
  lanes: SpaceTaskBoardLane[];
};

type TaskBoardQuest = Pick<
  QuestRecord,
  | 'id'
  | 'slug'
  | 'name'
  | 'leadPersonId'
  | 'leadName'
  | 'members'
  | 'milestones'
  | 'status'
  | 'proposalStatus'
  | 'proposalWeb3Id'
  | 'proposalWithdrawn'
>;

/**
 * The status a quest has on the Task Board, or null when it gets no swimlane.
 * Completed, archived, rejected and unpublished quests are not work the space
 * is doing.
 */
export function spaceTaskBoardQuestStatus(
  quest: TaskBoardQuest,
): SpaceTaskBoardQuestStatus | null {
  const bucket = questListBucket(quest);
  return bucket === 'completed' ||
    bucket === 'archived' ||
    bucket === 'unpublished' ||
    bucket === 'rejected'
    ? null
    : bucket;
}

/**
 * Map a milestone's own status onto the Task Board's four columns. Milestones
 * have no "in review" state, so they never land in that column.
 */
export function milestoneStatusToBoardColumn(
  status: QuestMilestoneStatus,
): QuestTaskStatus {
  switch (status) {
    case 'in_progress':
      return 'in_progress';
    case 'done':
      return 'done';
    default:
      return 'todo';
  }
}

/**
 * Map a Task Board column back onto a milestone status. `in_review` has no
 * milestone equivalent, so drops there are rejected.
 */
export function boardColumnToMilestoneStatus(
  status: QuestTaskStatus,
): QuestMilestoneStatus | null {
  switch (status) {
    case 'todo':
      return 'not_started';
    case 'in_progress':
      return 'in_progress';
    case 'done':
      return 'done';
    default:
      return null;
  }
}

function boardMilestone(
  milestone: QuestMilestoneRecord,
): SpaceTaskBoardMilestone {
  return {
    id: milestone.id,
    questId: milestone.questId,
    order: milestone.order,
    name: milestone.name,
    dueDate: milestone.dueDate,
    status: milestone.status,
    ownerPersonId: milestone.ownerPersonId,
    ownerName: milestone.ownerName,
  };
}

/**
 * Swimlanes in the order of the Quests screen filters (active first), then in
 * the order the quests came in. An open quest with no tasks or milestones still
 * gets a lane, so the space's work is visible even before anyone adds a card.
 */
export function buildSpaceTaskBoardLanes(
  quests: readonly TaskBoardQuest[],
  tasks: readonly SpaceTaskBoardTask[],
): SpaceTaskBoardLane[] {
  const tasksByQuest = new Map<number, SpaceTaskBoardTask[]>();
  for (const task of tasks) {
    const list = tasksByQuest.get(task.questId) ?? [];
    list.push(task);
    tasksByQuest.set(task.questId, list);
  }

  const lanes = quests.flatMap((quest): SpaceTaskBoardLane[] => {
    const status = spaceTaskBoardQuestStatus(quest);
    if (!status) return [];
    return [
      {
        id: quest.id,
        slug: quest.slug,
        name: quest.name,
        status,
        questStatus: quest.status,
        leadPersonId: quest.leadPersonId ?? null,
        leadName: quest.leadName ?? '',
        members: (quest.members ?? []).map((member) => ({
          personId: member.personId,
        })),
        milestones: [...quest.milestones]
          .map(boardMilestone)
          .sort((a, b) => a.order - b.order),
        tasks: tasksByQuest.get(quest.id) ?? [],
      },
    ];
  });
  return lanes.sort(
    (a, b) =>
      QUEST_LIST_FILTERS.indexOf(a.status) -
      QUEST_LIST_FILTERS.indexOf(b.status),
  );
}
