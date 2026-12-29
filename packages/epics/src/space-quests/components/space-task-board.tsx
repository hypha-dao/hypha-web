'use client';

import { useAuthentication } from '@hypha-platform/authentication';
import {
  QUEST_TASK_STATUSES,
  QUEST_TASK_STATUS_COLORS,
  boardColumnToMilestoneStatus,
  milestoneStatusToBoardColumn,
  spaceQuestDetailHref,
  useMe,
  type QuestTaskStatus,
  type SpaceTaskBoard,
  type SpaceTaskBoardLane,
  type SpaceTaskBoardMilestone,
  type SpaceTaskBoardTask,
} from '@hypha-platform/core/client';
import type { Locale } from '@hypha-platform/i18n';
import { Button, Skeleton, useIsMobile } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { SquareCheckBig } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SpaceEmptyCard } from '../../common/space-empty-card';
import { useSpaceMenuLabel } from '../../common/use-named-space-screen';
import {
  PipelineLaneSection,
  useCollapsedPipelineLanes,
} from '../../pipeline/components/pipeline-lane-section';
import { TASK_BOARD_LANE_COLLAPSE_STORAGE_KEY_PREFIX } from '../../pipeline/lib/pipeline-lane-collapse';
import {
  PIPELINE_CARD_STACK_CLASS,
  PIPELINE_SWIMLANE_STATUS_COLUMN_CLASS,
} from '../../pipeline/utils/pipeline-board-layout';
import {
  handlePipelineColumnShellWheel,
  handlePipelineColumnWheel,
} from '../../pipeline/utils/pipeline-column-scroll';
import {
  patchQuestTaskRequest,
  patchSpaceQuestRequest,
  useSpaceTaskBoard,
} from '../hooks/use-space-quests';
import { useTaskBoardFilters } from '../hooks/use-task-board-filters';
import { groupQuestTasksByStatus } from '../utils/quest-task-filters';
import {
  getMilestoneStatusDragId,
  getTaskStatusDragSlug,
  handleColumnDragOver,
  isDragLeaveColumn,
  setMilestoneStatusDragData,
  setTaskStatusDragData,
} from '../utils/quest-status-dnd';
import {
  applySpaceTaskBoardStatusMove,
  canEditSpaceTaskBoardLane,
  milestoneStatusPatchForBoardMove,
  type SpaceTaskBoardDragItem,
} from '../utils/space-task-board-dnd';
import {
  EMPTY_SPACE_TASK_BOARD_FILTERS,
  TASK_BOARD_FILTER_ALL,
  availableTaskBoardFilters,
  filterTaskBoardLanes,
  taskBoardCardCounts,
} from '../utils/task-board-filters';
import { QuestMilestoneBoardCardContent } from './quest-milestone-board-card';
import { QuestStatusBadge } from './quest-status-badge';
import { QUEST_TASK_CARD_CLASS, QuestTaskCardContent } from './quest-task-card';
import { TaskBoardFilterBar } from './task-board-filter-bar';

type BoardProps = { lang: Locale; spaceSlug: string };

/**
 * Status row for the Task Board. Caps height and keeps overflow inside each
 * column so a tall DONE stack scrolls instead of clipping under the next lane.
 * Horizontal scroll keeps all four columns reachable below the md breakpoint
 * width where they no longer fit side by side.
 */
const TASK_BOARD_STATUS_ROW_CLASS = cn(
  'flex w-full min-h-0 flex-col overflow-visible',
  'md:h-[min(calc(100dvh-13rem),46rem)] md:max-h-[min(calc(100dvh-13rem),46rem)] md:min-h-[9rem] md:flex-row md:overflow-x-auto md:overflow-y-hidden',
);

function TaskBoardSkeleton() {
  return (
    <div
      className="flex min-w-0 flex-col gap-4"
      data-testid="task-board-skeleton"
      aria-hidden
    >
      <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="flex min-w-0 flex-col gap-1.5">
            <Skeleton loading className="h-3 w-16" />
            <Skeleton loading className="h-9 w-full" />
          </div>
        ))}
      </div>
      {Array.from({ length: 2 }).map((_, lane) => (
        <div key={lane} className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center gap-3">
            <Skeleton loading className="h-5 w-48" />
            <Skeleton loading className="h-5 w-14" />
          </div>
          <div
            className={cn('flex w-full min-w-0', TASK_BOARD_STATUS_ROW_CLASS)}
          >
            {Array.from({ length: 4 }).map((_, column) => (
              <div
                key={column}
                className={cn(
                  PIPELINE_SWIMLANE_STATUS_COLUMN_CLASS,
                  'gap-2 p-3 md:h-full md:min-h-0',
                )}
              >
                <Skeleton loading className="h-3 w-16" />
                <Skeleton loading className="h-20 w-full" />
                <Skeleton loading className="h-16 w-full" />
                <Skeleton loading className="h-20 w-full" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function TaskBoardColumn({
  lang,
  spaceSlug,
  lane,
  status,
  tasks,
  milestones,
  labelMilestones,
  canEdit,
  isMobile,
  draggingItem,
  dropTarget,
  onDragItem,
  onDropTarget,
  onClearDrag,
  onMoveStatus,
}: BoardProps & {
  lane: SpaceTaskBoardLane;
  status: QuestTaskStatus;
  tasks: readonly SpaceTaskBoardTask[];
  milestones: readonly SpaceTaskBoardMilestone[];
  labelMilestones: readonly SpaceTaskBoardMilestone[];
  canEdit: boolean;
  isMobile: boolean;
  draggingItem: SpaceTaskBoardDragItem | null;
  dropTarget: { laneSlug: string; status: QuestTaskStatus } | null;
  onDragItem: (item: SpaceTaskBoardDragItem | null) => void;
  onDropTarget: (
    target: { laneSlug: string; status: QuestTaskStatus } | null,
  ) => void;
  onClearDrag: () => void;
  onMoveStatus: (
    item: SpaceTaskBoardDragItem,
    status: QuestTaskStatus,
  ) => Promise<unknown>;
}) {
  const t = useTranslations('SpaceQuests');
  const router = useRouter();
  const columnRef = useRef<HTMLDivElement>(null);
  const stackRef = useRef<HTMLDivElement>(null);
  const cardCount = tasks.length + milestones.length;
  const draggingSlugRef = useRef<string | null>(null);
  const draggingMilestoneRef = useRef<number | null>(null);

  const isDropTarget =
    dropTarget?.laneSlug === lane.slug && dropTarget.status === status;
  const showPlaceholder =
    canEdit &&
    isDropTarget &&
    draggingItem != null &&
    draggingItem.laneSlug === lane.slug &&
    (draggingItem.kind === 'task'
      ? draggingItem.task.status !== status
      : boardColumnToMilestoneStatus(status) != null &&
        draggingItem.milestone.status !== boardColumnToMilestoneStatus(status));

  // React's onWheel is passive: attach native listeners so preventDefault works.
  useEffect(() => {
    const shell = columnRef.current;
    const stack = stackRef.current;
    if (!shell || !stack) return;
    const options = { passive: false };
    shell.addEventListener('wheel', handlePipelineColumnShellWheel, options);
    stack.addEventListener('wheel', handlePipelineColumnWheel, options);
    return () => {
      shell.removeEventListener('wheel', handlePipelineColumnShellWheel);
      stack.removeEventListener('wheel', handlePipelineColumnWheel);
    };
  }, []);

  const acceptDrop = canEdit && !isMobile;

  return (
    <div
      ref={columnRef}
      className={cn(
        PIPELINE_SWIMLANE_STATUS_COLUMN_CLASS,
        'md:h-full md:min-h-0',
        isDropTarget && 'bg-foreground/[0.03]',
      )}
      data-testid={`task-board-column-${lane.slug}-${status}`}
    >
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b border-border/40 px-3 py-2.5"
        style={{ borderTop: `2px solid ${QUEST_TASK_STATUS_COLORS[status]}` }}
      >
        <span className="truncate text-xs font-semibold uppercase tracking-wide text-foreground">
          {t(`tasks.statusColumn.${status}`)}
        </span>
        <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
          {cardCount}
        </span>
      </div>
      <div
        ref={stackRef}
        data-pipeline-card-stack=""
        className={cn(PIPELINE_CARD_STACK_CLASS, 'md:pb-3')}
        onDragOver={
          acceptDrop
            ? (event) => {
                handleColumnDragOver(event);
                onDropTarget({ laneSlug: lane.slug, status });
              }
            : undefined
        }
        onDragLeave={
          acceptDrop
            ? (event) => {
                if (
                  isDragLeaveColumn(event, event.currentTarget as HTMLElement)
                ) {
                  onDropTarget(null);
                }
              }
            : undefined
        }
        onDrop={
          acceptDrop
            ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                const taskSlug = getTaskStatusDragSlug(
                  event,
                  draggingSlugRef.current,
                );
                const milestoneId = getMilestoneStatusDragId(
                  event,
                  draggingMilestoneRef.current,
                );

                let resolved: SpaceTaskBoardDragItem | null = null;
                if (
                  draggingItem?.laneSlug === lane.slug &&
                  ((draggingItem.kind === 'task' &&
                    (taskSlug == null ||
                      draggingItem.task.slug === taskSlug)) ||
                    (draggingItem.kind === 'milestone' &&
                      (milestoneId == null ||
                        draggingItem.milestone.id === milestoneId)))
                ) {
                  resolved = draggingItem;
                } else if (taskSlug != null) {
                  const task = lane.tasks.find(
                    (entry) => entry.slug === taskSlug,
                  );
                  if (task) {
                    resolved = {
                      kind: 'task',
                      laneSlug: lane.slug,
                      task,
                    };
                  }
                } else if (milestoneId != null) {
                  const milestone = lane.milestones.find(
                    (entry) => entry.id === milestoneId,
                  );
                  if (milestone) {
                    resolved = {
                      kind: 'milestone',
                      laneSlug: lane.slug,
                      milestone,
                    };
                  }
                }

                if (
                  !resolved ||
                  resolved.laneSlug !== lane.slug ||
                  (resolved.kind === 'task'
                    ? resolved.task.status === status
                    : boardColumnToMilestoneStatus(status) == null ||
                      resolved.milestone.status ===
                        boardColumnToMilestoneStatus(status))
                ) {
                  onClearDrag();
                  return;
                }
                void onMoveStatus(resolved, status);
                onClearDrag();
              }
            : undefined
        }
      >
        {showPlaceholder && draggingItem ? (
          <div className="overflow-hidden border border-dashed border-border/70 bg-transparent px-3.5 py-3">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t('tasks.dropToMove', {
                status: t(`tasks.statusColumn.${status}`),
              })}
            </p>
            <p className="line-clamp-2 text-sm font-medium text-foreground">
              {draggingItem.kind === 'task'
                ? draggingItem.task.title
                : draggingItem.milestone.name}
            </p>
          </div>
        ) : null}
        {milestones.map((milestone) => {
          const overviewHref = spaceQuestDetailHref(lang, spaceSlug, lane.slug);
          const isDragging =
            draggingItem?.kind === 'milestone' &&
            draggingItem.milestone.id === milestone.id;
          return (
            <button
              key={`milestone-${milestone.id}`}
              type="button"
              draggable={canEdit && !isMobile}
              onClick={() => router.push(overviewHref)}
              onDragStart={
                canEdit && !isMobile
                  ? (event) => {
                      setMilestoneStatusDragData(event, milestone.id);
                      draggingMilestoneRef.current = milestone.id;
                      onDragItem({
                        kind: 'milestone',
                        laneSlug: lane.slug,
                        milestone,
                      });
                    }
                  : undefined
              }
              onDragEnd={canEdit && !isMobile ? onClearDrag : undefined}
              onDragOver={
                canEdit && !isMobile
                  ? (event) => {
                      handleColumnDragOver(event);
                      onDropTarget({ laneSlug: lane.slug, status });
                    }
                  : undefined
              }
              className={cn(
                QUEST_TASK_CARD_CLASS,
                isDragging && 'opacity-40 scale-[0.98]',
              )}
              data-testid={`task-board-milestone-${milestone.id}`}
              data-href={overviewHref}
            >
              <QuestMilestoneBoardCardContent milestone={milestone} />
            </button>
          );
        })}
        {tasks.map((task) => {
          const taskHref = spaceQuestDetailHref(
            lang,
            spaceSlug,
            lane.slug,
            'tasks',
            task.slug,
          );
          const isDragging =
            draggingItem?.kind === 'task' &&
            draggingItem.task.slug === task.slug;
          return (
            <button
              key={`task-${task.id}`}
              type="button"
              draggable={canEdit && !isMobile}
              onClick={() => router.push(taskHref)}
              onDragStart={
                canEdit && !isMobile
                  ? (event) => {
                      setTaskStatusDragData(event, task.slug);
                      draggingSlugRef.current = task.slug;
                      onDragItem({
                        kind: 'task',
                        laneSlug: lane.slug,
                        task,
                      });
                    }
                  : undefined
              }
              onDragEnd={canEdit && !isMobile ? onClearDrag : undefined}
              onDragOver={
                canEdit && !isMobile
                  ? (event) => {
                      handleColumnDragOver(event);
                      onDropTarget({ laneSlug: lane.slug, status });
                    }
                  : undefined
              }
              className={cn(
                QUEST_TASK_CARD_CLASS,
                isDragging && 'opacity-40 scale-[0.98]',
              )}
              data-testid={`task-board-card-${task.slug}`}
              data-href={taskHref}
            >
              <QuestTaskCardContent task={task} milestones={labelMilestones} />
            </button>
          );
        })}
        {cardCount === 0 && !showPlaceholder ? (
          <p className="px-3 py-3 text-center text-xs text-muted-foreground md:py-6">
            {t('taskBoard.columnEmpty')}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function milestonesByBoardColumn(
  milestones: readonly SpaceTaskBoardMilestone[],
): Record<QuestTaskStatus, SpaceTaskBoardMilestone[]> {
  const grouped: Record<QuestTaskStatus, SpaceTaskBoardMilestone[]> = {
    todo: [],
    in_progress: [],
    in_review: [],
    done: [],
  };
  for (const milestone of milestones) {
    grouped[milestoneStatusToBoardColumn(milestone.status)].push(milestone);
  }
  return grouped;
}

/** Every open quest's tasks and milestones: a swimlane per quest, a column per status. */
export function SpaceTaskBoard({ lang, spaceSlug }: BoardProps) {
  const t = useTranslations('SpaceQuests');
  const screenTitle = useSpaceMenuLabel(spaceSlug, 'task-board');
  const { getAccessToken } = useAuthentication();
  const { person } = useMe();
  const isMobile = useIsMobile() ?? false;
  const { board, error, isLoading, refresh } = useSpaceTaskBoard(spaceSlug);
  const { collapsedLanes, toggleLane } = useCollapsedPipelineLanes(
    spaceSlug,
    TASK_BOARD_LANE_COLLAPSE_STORAGE_KEY_PREFIX,
  );
  const { filters: requestedFilters, changeFilters } = useTaskBoardFilters();
  const tPipeline = useTranslations('Pipeline');
  const [draggingItem, setDraggingItem] =
    useState<SpaceTaskBoardDragItem | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    laneSlug: string;
    status: QuestTaskStatus;
  } | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const boardRef = useRef<SpaceTaskBoard | undefined>(board);
  boardRef.current = board;

  const clearDragState = useCallback(() => {
    setDraggingItem(null);
    setDropTarget(null);
  }, []);

  const allLanes = board?.lanes ?? [];
  const filters = availableTaskBoardFilters(allLanes, requestedFilters);
  const lanes = filterTaskBoardLanes(allLanes, filters);
  const counts = taskBoardCardCounts(lanes);
  const labelMilestonesByLaneId = new Map(
    allLanes.map((lane) => [lane.id, lane.milestones] as const),
  );
  const statuses = QUEST_TASK_STATUSES.filter(
    (status) =>
      filters.status === TASK_BOARD_FILTER_ALL || status === filters.status,
  );
  const viewer =
    person?.id != null
      ? {
          id: person.id,
          name: [person.name, person.surname].filter(Boolean).join(' ').trim(),
        }
      : null;

  const moveStatus = async (
    item: SpaceTaskBoardDragItem,
    status: QuestTaskStatus,
  ) => {
    const current = boardRef.current;
    if (!current) return;
    const next = applySpaceTaskBoardStatusMove(current, item, status);
    if (!next) return;
    const lane =
      current.lanes.find((entry) => entry.slug === item.laneSlug) ?? null;
    if (!lane) return;

    setMoveError(null);
    await refresh(next, { revalidate: false });
    try {
      if (item.kind === 'task') {
        await patchQuestTaskRequest({
          spaceSlug,
          questSlug: item.laneSlug,
          taskSlug: item.task.slug,
          patch: { status },
          getAccessToken,
        });
      } else {
        const patch = milestoneStatusPatchForBoardMove(
          lane,
          item.milestone.id,
          status,
        );
        if (!patch) {
          await refresh(current, { revalidate: false });
          return;
        }
        await patchSpaceQuestRequest({
          spaceSlug,
          questSlug: item.laneSlug,
          patch,
          getAccessToken,
        });
      }
      await refresh();
    } catch {
      await refresh(current, { revalidate: false });
      setMoveError(t('tasks.moveFailed'));
    }
  };

  return (
    <div
      className="flex min-w-0 flex-col gap-4 pb-16"
      data-testid="space-task-board"
    >
      <header className="craft-page-header">
        <h1 className="craft-page-title text-6 font-medium">{screenTitle}</h1>
      </header>

      {error ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-6 bg-red-2 px-3 py-2 text-2 text-red-11"
          role="alert"
        >
          <span>{t('taskBoard.loadFailed')}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void refresh();
            }}
          >
            {t('error.retry')}
          </Button>
        </div>
      ) : null}

      {moveError ? (
        <p
          className="border border-error-6 bg-background-2 px-3 py-2 text-[12px] text-error-11"
          role="alert"
          data-testid="task-board-move-error"
        >
          {moveError}
        </p>
      ) : null}

      {!board ? (
        isLoading ? (
          <TaskBoardSkeleton />
        ) : null
      ) : board.lanes.length === 0 ? (
        <SpaceEmptyCard
          icon={SquareCheckBig}
          title={t('taskBoard.emptyTitle')}
          description={t('taskBoard.emptyDescription')}
        />
      ) : (
        <>
          <div className="flex flex-col gap-2 lg:flex-row lg:items-end lg:justify-between lg:gap-3">
            <TaskBoardFilterBar
              lanes={board.lanes}
              filters={filters}
              onChange={changeFilters}
            />
            <p
              className="whitespace-nowrap text-[12px] text-neutral-11"
              data-testid="task-board-filter-count"
            >
              {t('taskBoard.filteredCount', {
                n: counts.total,
                m: counts.done,
              })}
            </p>
          </div>
          {lanes.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-1 py-6 text-center text-2 text-muted-foreground">
              <p>{tPipeline('empty.filtered')}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => changeFilters(EMPTY_SPACE_TASK_BOARD_FILTERS)}
              >
                {tPipeline('reset')}
              </Button>
            </div>
          ) : null}
          <div className="flex min-w-0 flex-col">
            {lanes.map((lane) => {
              const byStatus = groupQuestTasksByStatus(lane.tasks);
              const milestonesByStatus = milestonesByBoardColumn(
                lane.milestones,
              );
              const labelMilestones =
                labelMilestonesByLaneId.get(lane.id) ?? lane.milestones;
              const laneCount = lane.tasks.length + lane.milestones.length;
              const canEdit = canEditSpaceTaskBoardLane(viewer, lane);
              return (
                <PipelineLaneSection
                  key={lane.id}
                  laneSlug={lane.slug}
                  title={lane.name}
                  count={laneCount}
                  collapsed={collapsedLanes.includes(lane.slug)}
                  onToggle={() => toggleLane(lane.slug)}
                  expandLabel={t('taskBoard.laneExpand')}
                  collapseLabel={t('taskBoard.laneCollapse')}
                  actions={
                    <>
                      <QuestStatusBadge
                        quest={{ status: lane.status, proposalStatus: null }}
                      />
                      <Link
                        href={spaceQuestDetailHref(lang, spaceSlug, lane.slug)}
                        className="text-1 whitespace-nowrap text-accent-11 hover:underline"
                      >
                        {t('taskBoard.openQuest')}
                      </Link>
                    </>
                  }
                >
                  <div
                    className={cn(
                      'flex w-full min-w-0 bg-background',
                      TASK_BOARD_STATUS_ROW_CLASS,
                    )}
                    data-testid={`task-board-status-row-${lane.slug}`}
                  >
                    {statuses.map((status) => (
                      <TaskBoardColumn
                        key={status}
                        lang={lang}
                        spaceSlug={spaceSlug}
                        lane={lane}
                        status={status}
                        tasks={byStatus[status]}
                        milestones={milestonesByStatus[status]}
                        labelMilestones={labelMilestones}
                        canEdit={canEdit}
                        isMobile={isMobile}
                        draggingItem={draggingItem}
                        dropTarget={dropTarget}
                        onDragItem={setDraggingItem}
                        onDropTarget={setDropTarget}
                        onClearDrag={clearDragState}
                        onMoveStatus={moveStatus}
                      />
                    ))}
                  </div>
                </PipelineLaneSection>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
