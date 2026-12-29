import { QUEST_LIST_FILTERS, type QuestListFilter } from './constants';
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

export type SpaceTaskBoardQuestStatus = Exclude<
  QuestListFilter,
  'completed' | 'rejected'
>;

/** One swimlane: a quest and its tasks. */
export type SpaceTaskBoardLane = Pick<QuestRecord, 'id' | 'slug' | 'name'> & {
  status: SpaceTaskBoardQuestStatus;
  milestones: Array<Pick<QuestMilestoneRecord, 'id' | 'order' | 'name'>>;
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
 * Swimlanes in the order of the Quests screen filters (active first), then in
 * the order the quests came in. An open quest with no tasks still gets a lane,
 * so the space's work is visible even before anyone adds a card.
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
        milestones: quest.milestones.map(({ id, order, name }) => ({
          id,
          order,
          name,
        })),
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
