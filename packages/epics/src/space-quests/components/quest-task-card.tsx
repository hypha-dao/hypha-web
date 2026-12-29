'use client';

import type {
  QuestMilestoneRecord,
  SpaceTaskBoardTask,
} from '@hypha-platform/core/client';
import { cn } from '@hypha-platform/ui-utils';
import { MessageSquare } from 'lucide-react';
import { SIGNAL_KANBAN_TASK_CARD_SHELL_CLASS } from '../../coherence/utils/signal-board-layout';
import {
  QuestTaskAssigneeAvatars,
  QuestTaskTypeTag,
} from './quest-task-chrome';

export const QUEST_TASK_CARD_CLASS = cn(
  'w-full border border-border bg-background p-3 text-left hover:border-foreground/40',
  SIGNAL_KANBAN_TASK_CARD_SHELL_CLASS,
);

function milestoneLabel(
  milestoneId: number,
  milestones: ReadonlyArray<
    Pick<QuestMilestoneRecord, 'id' | 'order' | 'name'>
  >,
): string {
  const milestone = milestones.find((item) => item.id === milestoneId);
  if (!milestone) return '';
  return `M${milestone.order} · ${milestone.name}`;
}

/** Card body shared by a quest's own board and the space-wide Task Board. */
export function QuestTaskCardContent({
  task,
  milestones,
}: {
  task: Pick<
    SpaceTaskBoardTask,
    'title' | 'type' | 'milestoneId' | 'messageCount' | 'assignees'
  >;
  milestones: ReadonlyArray<
    Pick<QuestMilestoneRecord, 'id' | 'order' | 'name'>
  >;
}) {
  return (
    <>
      <p className="line-clamp-2 text-sm font-medium text-foreground">
        {task.title}
      </p>
      <p className="mt-1 truncate text-[11px] text-neutral-11">
        {milestoneLabel(task.milestoneId, milestones)}
      </p>
      <div className="mt-auto flex items-end justify-between gap-2 pt-3">
        <span className="flex items-center gap-2">
          <QuestTaskTypeTag type={task.type} />
          {task.messageCount > 0 ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-neutral-11">
              <MessageSquare className="size-3.5" />
              {task.messageCount}
            </span>
          ) : null}
        </span>
        <QuestTaskAssigneeAvatars assignees={task.assignees} />
      </div>
    </>
  );
}
