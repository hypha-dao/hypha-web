import {
  boardColumnToMilestoneStatus,
  buildMilestoneStatusPatch,
  canEditQuestTasks,
  type QuestTaskStatus,
  type SpaceTaskBoard,
  type SpaceTaskBoardLane,
  type SpaceTaskBoardMilestone,
  type SpaceTaskBoardTask,
} from '@hypha-platform/core/client';

export type SpaceTaskBoardDragItem =
  | {
      kind: 'task';
      laneSlug: string;
      task: SpaceTaskBoardTask;
    }
  | {
      kind: 'milestone';
      laneSlug: string;
      milestone: SpaceTaskBoardMilestone;
    };

/** Same rule the quest page uses for task and milestone status edits. */
export function canEditSpaceTaskBoardLane(
  viewer: { id?: number | null; name?: string | null } | null | undefined,
  lane: Pick<
    SpaceTaskBoardLane,
    'leadPersonId' | 'leadName' | 'members' | 'questStatus'
  >,
): boolean {
  return canEditQuestTasks(viewer, {
    leadPersonId: lane.leadPersonId,
    leadName: lane.leadName,
    members: lane.members.map((member) => ({
      personId: member.personId,
      memberName: '',
      id: 0,
      questId: 0,
      memberAvatarUrl: null,
      roleLabel: null,
      responsibilities: [],
      order: 0,
    })),
    status: lane.questStatus,
  });
}

/**
 * Apply a status change to one card inside its lane. Returns null when the
 * drop is invalid (wrong lane, same status, or milestone → in_review).
 */
export function applySpaceTaskBoardStatusMove(
  board: SpaceTaskBoard,
  item: SpaceTaskBoardDragItem,
  status: QuestTaskStatus,
): SpaceTaskBoard | null {
  const lane = board.lanes.find((entry) => entry.slug === item.laneSlug);
  if (!lane) return null;

  if (item.kind === 'task') {
    if (item.task.status === status) return null;
    return {
      ...board,
      lanes: board.lanes.map((entry) =>
        entry.slug !== item.laneSlug
          ? entry
          : {
              ...entry,
              tasks: entry.tasks.map((task) =>
                task.id === item.task.id ? { ...task, status } : task,
              ),
            },
      ),
    };
  }

  const milestoneStatus = boardColumnToMilestoneStatus(status);
  if (!milestoneStatus || item.milestone.status === milestoneStatus) {
    return null;
  }
  return {
    ...board,
    lanes: board.lanes.map((entry) =>
      entry.slug !== item.laneSlug
        ? entry
        : {
            ...entry,
            milestones: entry.milestones.map((milestone) =>
              milestone.id === item.milestone.id
                ? { ...milestone, status: milestoneStatus }
                : milestone,
            ),
          },
    ),
  };
}

export function milestoneStatusPatchForBoardMove(
  lane: SpaceTaskBoardLane,
  milestoneId: number,
  status: QuestTaskStatus,
) {
  const milestoneStatus = boardColumnToMilestoneStatus(status);
  if (!milestoneStatus) return null;
  return buildMilestoneStatusPatch(
    lane.milestones,
    milestoneId,
    milestoneStatus,
  );
}
