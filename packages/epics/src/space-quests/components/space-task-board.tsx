'use client';

import {
  QUEST_TASK_STATUSES,
  QUEST_TASK_STATUS_COLORS,
  milestoneStatusToBoardColumn,
  spaceQuestDetailHref,
  type QuestTaskStatus,
  type SpaceTaskBoardLane,
  type SpaceTaskBoardMilestone,
  type SpaceTaskBoardTask,
} from '@hypha-platform/core/client';
import type { Locale } from '@hypha-platform/i18n';
import { Button, Skeleton } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { SquareCheckBig } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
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
import { useSpaceTaskBoard } from '../hooks/use-space-quests';
import { useTaskBoardFilters } from '../hooks/use-task-board-filters';
import { groupQuestTasksByStatus } from '../utils/quest-task-filters';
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

function milestoneBoardHref(
  lang: Locale,
  spaceSlug: string,
  questSlug: string,
  milestoneId: number,
): string {
  return `${spaceQuestDetailHref(
    lang,
    spaceSlug,
    questSlug,
    'tasks',
  )}?milestone=${milestoneId}`;
}

function TaskBoardColumn({
  lang,
  spaceSlug,
  lane,
  status,
  tasks,
  milestones,
  labelMilestones,
}: BoardProps & {
  lane: SpaceTaskBoardLane;
  status: QuestTaskStatus;
  tasks: readonly SpaceTaskBoardTask[];
  /** Milestone cards shown in this column (already filtered). */
  milestones: readonly SpaceTaskBoardMilestone[];
  /** Full quest milestones for task-card subtitles (never filter-shrunk). */
  labelMilestones: readonly SpaceTaskBoardMilestone[];
}) {
  const t = useTranslations('SpaceQuests');
  const columnRef = useRef<HTMLDivElement>(null);
  const stackRef = useRef<HTMLDivElement>(null);
  const cardCount = tasks.length + milestones.length;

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

  return (
    <div
      ref={columnRef}
      className={cn(
        PIPELINE_SWIMLANE_STATUS_COLUMN_CLASS,
        'md:h-full md:min-h-0',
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
      >
        {milestones.map((milestone) => (
          <Link
            key={`milestone-${milestone.id}`}
            href={milestoneBoardHref(lang, spaceSlug, lane.slug, milestone.id)}
            className={QUEST_TASK_CARD_CLASS}
            data-testid={`task-board-milestone-${milestone.id}`}
          >
            <QuestMilestoneBoardCardContent milestone={milestone} />
          </Link>
        ))}
        {tasks.map((task) => (
          <Link
            key={`task-${task.id}`}
            href={spaceQuestDetailHref(
              lang,
              spaceSlug,
              lane.slug,
              'tasks',
              task.slug,
            )}
            className={QUEST_TASK_CARD_CLASS}
            data-testid={`task-board-card-${task.slug}`}
          >
            <QuestTaskCardContent task={task} milestones={labelMilestones} />
          </Link>
        ))}
        {cardCount === 0 ? (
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
  const { board, error, isLoading, refresh } = useSpaceTaskBoard(spaceSlug);
  const { collapsedLanes, toggleLane } = useCollapsedPipelineLanes(
    spaceSlug,
    TASK_BOARD_LANE_COLLAPSE_STORAGE_KEY_PREFIX,
  );
  const { filters: requestedFilters, changeFilters } = useTaskBoardFilters();
  const tPipeline = useTranslations('Pipeline');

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
                        href={spaceQuestDetailHref(
                          lang,
                          spaceSlug,
                          lane.slug,
                          'tasks',
                        )}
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
