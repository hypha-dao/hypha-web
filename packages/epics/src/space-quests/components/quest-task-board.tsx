'use client';

import {
  QUEST_TASK_STATUSES,
  QUEST_TASK_STATUS_COLORS,
  QUEST_TASK_TYPES,
  questTaskCounts,
  type QuestMilestoneRecord,
  type QuestTaskRecord,
  type QuestTaskStatus,
} from '@hypha-platform/core/client';
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useIsMobile,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { MessageSquare, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SIGNAL_KANBAN_COLUMN_SHELL_CLASS,
  SIGNAL_KANBAN_TASK_CARD_SHELL_CLASS,
} from '../../coherence/utils/signal-board-layout';
import { SignalStatusCardStack } from '../../coherence/components/signal-status-card-stack';
import {
  getSignalDragSlug,
  handleColumnDragOver,
  isDragLeaveColumn,
  setSignalDragData,
} from '../../coherence/utils/signal-dnd-utils';
import { handleSignalColumnShellWheel } from '../../coherence/utils/signal-column-scroll-chain';
import type { QuestSpaceMember } from '../hooks/use-space-quests';
import {
  applyQuestTaskBoardFilterPatch,
  filterQuestTasks,
  groupQuestTasksByStatus,
  type QuestTaskBoardFilters,
} from '../utils/quest-task-filters';
import {
  QuestTaskAssigneeAvatars,
  QuestTaskTypeTag,
} from './quest-task-chrome';

const TASK_BOARD_MOBILE_STATUS_KEY = 'quest-task-board-mobile-status';
const TASK_BOARD_FILTER_CONTROL_CLASS =
  'h-8 min-h-8 rounded-none px-2 py-0 text-xs';

function resolveStoredMobileStatus(storageKey: string): QuestTaskStatus {
  if (typeof window === 'undefined') return 'todo';
  try {
    const stored = sessionStorage.getItem(storageKey);
    if (
      stored === 'todo' ||
      stored === 'in_progress' ||
      stored === 'in_review' ||
      stored === 'done'
    ) {
      return stored;
    }
  } catch {
    // sessionStorage may be unavailable
  }
  return 'todo';
}

function milestoneLabel(
  task: QuestTaskRecord,
  milestones: readonly QuestMilestoneRecord[],
): string {
  const milestone = milestones.find((item) => item.id === task.milestoneId);
  if (!milestone) return '';
  return `M${milestone.order} · ${milestone.name}`;
}

export function QuestTaskBoard({
  tasks,
  milestones,
  spaceMembers,
  filters,
  onFiltersChange,
  onOpenTask,
  onMoveStatus,
  onNewTask,
  canEdit,
  spaceSlug,
  questSlug,
}: {
  tasks: readonly QuestTaskRecord[];
  milestones: readonly QuestMilestoneRecord[];
  spaceMembers: readonly QuestSpaceMember[];
  filters: QuestTaskBoardFilters;
  onFiltersChange: (next: QuestTaskBoardFilters) => void;
  onOpenTask: (task: QuestTaskRecord) => void;
  onMoveStatus: (
    task: QuestTaskRecord,
    status: QuestTaskStatus,
  ) => Promise<unknown>;
  onNewTask: (preset?: {
    milestoneId?: number;
    status?: QuestTaskStatus;
  }) => void;
  canEdit: boolean;
  spaceSlug: string;
  questSlug: string;
}) {
  const t = useTranslations('SpaceQuests');
  const isMobile = useIsMobile() ?? false;
  const storageKey = `${TASK_BOARD_MOBILE_STATUS_KEY}:${spaceSlug}:${questSlug}`;
  const [draggingTask, setDraggingTask] = useState<QuestTaskRecord | null>(
    null,
  );
  const [dropTarget, setDropTarget] = useState<QuestTaskStatus | null>(null);
  const draggingSlugRef = useRef<string | null>(null);
  const [mobileStatus, setMobileStatus] = useState<QuestTaskStatus>(() =>
    resolveStoredMobileStatus(storageKey),
  );
  const [searchDraft, setSearchDraftState] = useState(filters.q);
  const searchDraftRef = useRef(searchDraft);
  searchDraftRef.current = searchDraft;
  const setSearchDraft = (value: string) => {
    searchDraftRef.current = value;
    setSearchDraftState(value);
  };
  const lastSentQRef = useRef(filters.q);
  const pendingFiltersRef = useRef(filters);
  const onFiltersChangeRef = useRef(onFiltersChange);
  onFiltersChangeRef.current = onFiltersChange;
  useEffect(() => {
    pendingFiltersRef.current = filters;
  }, [filters.assignee, filters.milestone, filters.q, filters.type]);
  const commitFilters = (patch: Partial<QuestTaskBoardFilters>) => {
    const next = applyQuestTaskBoardFilterPatch(
      pendingFiltersRef.current,
      patch,
    );
    pendingFiltersRef.current = next;
    onFiltersChange(next);
  };
  const [moveError, setMoveError] = useState<string | null>(null);

  useEffect(() => {
    setMobileStatus(resolveStoredMobileStatus(storageKey));
  }, [storageKey]);

  useEffect(() => {
    const lastSent = lastSentQRef.current;
    if (filters.q === lastSent || filters.q === lastSent.trim()) return;
    lastSentQRef.current = filters.q;
    setSearchDraft(filters.q);
  }, [filters.q]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const current = pendingFiltersRef.current;
      const draft = searchDraftRef.current;
      if (draft.trim() === current.q) return;
      lastSentQRef.current = draft;
      const next = applyQuestTaskBoardFilterPatch(current, { q: draft });
      pendingFiltersRef.current = next;
      onFiltersChangeRef.current(next);
    }, 300);
    return () => window.clearTimeout(handle);
  }, [searchDraft]);

  const filtered = useMemo(
    () =>
      filterQuestTasks(tasks, {
        milestone: filters.milestone,
        assignee: filters.assignee,
        type: filters.type,
        q: searchDraft,
      }),
    [filters.assignee, filters.milestone, filters.type, searchDraft, tasks],
  );
  const counts = questTaskCounts(filtered);
  const grouped = useMemo(() => groupQuestTasksByStatus(filtered), [filtered]);
  const visibleStatuses = isMobile
    ? QUEST_TASK_STATUSES.filter((status) => status === mobileStatus)
    : QUEST_TASK_STATUSES;

  const clearDragState = useCallback(() => {
    draggingSlugRef.current = null;
    setDraggingTask(null);
    setDropTarget(null);
  }, []);

  const handleMobileStatusChange = (status: QuestTaskStatus) => {
    setMobileStatus(status);
    try {
      sessionStorage.setItem(storageKey, status);
    } catch {
      // sessionStorage may be unavailable
    }
  };

  return (
    <div className="space-y-4" data-testid="quest-task-board">
      {moveError ? (
        <p
          className="border border-error-6 bg-background-2 px-3 py-2 text-[12px] text-error-11"
          role="alert"
        >
          {moveError}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-end lg:justify-between lg:gap-3">
        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <label className="min-w-0 space-y-0.5">
            <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-11">
              {t('tasks.milestone')}
            </span>
            <Select
              value={filters.milestone}
              onValueChange={(value) => commitFilters({ milestone: value })}
            >
              <SelectTrigger className={TASK_BOARD_FILTER_CONTROL_CLASS}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('tasks.filterAll')}</SelectItem>
                {milestones.map((milestone) => (
                  <SelectItem key={milestone.id} value={String(milestone.id)}>
                    M{milestone.order} · {milestone.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="min-w-0 space-y-0.5">
            <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-11">
              {t('tasks.assignee')}
            </span>
            <Select
              value={filters.assignee}
              onValueChange={(value) => commitFilters({ assignee: value })}
            >
              <SelectTrigger className={TASK_BOARD_FILTER_CONTROL_CLASS}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('tasks.filterAll')}</SelectItem>
                {spaceMembers.map((member) => (
                  <SelectItem
                    key={member.personId}
                    value={String(member.personId)}
                  >
                    {member.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="min-w-0 space-y-0.5">
            <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-11">
              {t('tasks.type.label')}
            </span>
            <Select
              value={filters.type}
              onValueChange={(value) => commitFilters({ type: value })}
            >
              <SelectTrigger className={TASK_BOARD_FILTER_CONTROL_CLASS}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('tasks.filterAll')}</SelectItem>
                {QUEST_TASK_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {t(`tasks.type.${type}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="min-w-0 space-y-0.5">
            <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-11">
              {t('tasks.search')}
            </span>
            <Input
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder={t('tasks.searchPlaceholder')}
              className={TASK_BOARD_FILTER_CONTROL_CLASS}
              rootClassName="h-8 min-h-8"
            />
          </label>
        </div>
        <div className="flex h-8 shrink-0 items-center gap-3 lg:mb-0">
          <p
            className="whitespace-nowrap text-[12px] text-neutral-11"
            data-testid="quest-task-filter-count"
          >
            {t('tasks.filteredCount', { n: counts.total, m: counts.done })}
          </p>
          {canEdit ? (
            <Button
              type="button"
              colorVariant="neutral"
              className="h-8 rounded-none bg-foreground px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-background hover:bg-foreground/90"
              onClick={() => onNewTask()}
              data-testid="quest-new-task"
            >
              <Plus className="size-4" />
              {t('tasks.new')}
            </Button>
          ) : null}
        </div>
      </div>

      {isMobile ? (
        <div className="md:hidden">
          <label
            htmlFor="quest-task-board-mobile-status"
            className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground"
          >
            {t('tasks.status.label')}
          </label>
          <Select
            value={mobileStatus}
            onValueChange={(value) =>
              handleMobileStatusChange(value as QuestTaskStatus)
            }
          >
            <SelectTrigger
              id="quest-task-board-mobile-status"
              className="h-9 w-full rounded-none border-border/60 bg-transparent shadow-none"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {QUEST_TASK_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  <span className="inline-flex items-center gap-2">
                    <span>{t(`tasks.statusColumn.${status}`)}</span>
                    <span className="text-muted-foreground">
                      ({grouped[status].length})
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      <div
        className={cn(
          'flex w-full',
          isMobile
            ? 'flex-col pb-1'
            : 'items-start overflow-x-auto pb-3 pt-0.5',
        )}
      >
        {visibleStatuses.map((status) => {
          const columnTasks = grouped[status];
          const isDropTarget = dropTarget === status;
          const showPlaceholder =
            canEdit &&
            isDropTarget &&
            draggingTask != null &&
            draggingTask.status !== status;
          return (
            <div
              key={status}
              className={cn(
                'flex flex-col border-border/50',
                isMobile
                  ? 'w-full min-w-0 border-b last:border-b-0'
                  : 'min-w-[17.5rem] flex-1 border-r last:border-r-0',
                SIGNAL_KANBAN_COLUMN_SHELL_CLASS,
                isDropTarget && 'bg-foreground/[0.03]',
              )}
              onWheel={handleSignalColumnShellWheel}
            >
              <div
                className="flex shrink-0 items-center justify-between gap-2 border-b border-border/40 px-3 py-2.5"
                style={{
                  borderTop: `2px solid ${QUEST_TASK_STATUS_COLORS[status]}`,
                }}
              >
                <span className="truncate text-xs font-semibold uppercase tracking-wide text-foreground">
                  {t(`tasks.statusColumn.${status}`)}
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {columnTasks.length}
                  </span>
                  {canEdit ? (
                    <button
                      type="button"
                      className="text-neutral-11 hover:text-foreground"
                      aria-label={t('tasks.addToColumn', {
                        status: t(`tasks.statusColumn.${status}`),
                      })}
                      onClick={() => onNewTask({ status })}
                    >
                      <Plus className="size-3.5" />
                    </button>
                  ) : null}
                </span>
              </div>
              <SignalStatusCardStack
                onDragOver={
                  canEdit
                    ? (event) => {
                        handleColumnDragOver(event);
                        setDropTarget(status);
                      }
                    : undefined
                }
                onDragLeave={
                  canEdit
                    ? (event) => {
                        if (
                          isDragLeaveColumn(
                            event,
                            event.currentTarget as HTMLElement,
                          )
                        ) {
                          setDropTarget((current) =>
                            current === status ? null : current,
                          );
                        }
                      }
                    : undefined
                }
                onDrop={
                  canEdit
                    ? (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const slug = getSignalDragSlug(
                          event,
                          draggingSlugRef.current,
                        );
                        const task =
                          filtered.find((item) => item.slug === slug) ??
                          draggingTask;
                        if (!task || task.status === status) {
                          clearDragState();
                          return;
                        }
                        setMoveError(null);
                        void onMoveStatus(task, status)
                          .then(() => setMoveError(null))
                          .catch(() => {
                            setMoveError(t('tasks.moveFailed'));
                          });
                        clearDragState();
                      }
                    : undefined
                }
              >
                {showPlaceholder && draggingTask ? (
                  <div className="overflow-hidden border border-dashed border-border/70 bg-transparent px-3.5 py-3">
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {t('tasks.dropToMove', {
                        status: t(`tasks.statusColumn.${status}`),
                      })}
                    </p>
                    <p className="line-clamp-2 text-sm font-medium text-foreground">
                      {draggingTask.title}
                    </p>
                  </div>
                ) : null}
                {columnTasks.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    draggable={canEdit && !isMobile}
                    onClick={() => onOpenTask(task)}
                    onDragStart={
                      canEdit && !isMobile
                        ? (event) => {
                            setSignalDragData(event, task.slug);
                            draggingSlugRef.current = task.slug;
                            setDraggingTask(task);
                          }
                        : undefined
                    }
                    onDragEnd={
                      canEdit && !isMobile ? clearDragState : undefined
                    }
                    onDragOver={
                      canEdit && !isMobile
                        ? (event) => {
                            handleColumnDragOver(event);
                            setDropTarget(status);
                          }
                        : undefined
                    }
                    className={cn(
                      'w-full border border-border bg-background p-3 text-left hover:border-foreground/40',
                      SIGNAL_KANBAN_TASK_CARD_SHELL_CLASS,
                      draggingTask?.slug === task.slug &&
                        'opacity-40 scale-[0.98]',
                    )}
                    data-testid={`quest-task-card-${task.slug}`}
                  >
                    <p className="line-clamp-2 text-sm font-medium text-foreground">
                      {task.title}
                    </p>
                    <p className="mt-1 truncate text-[11px] text-neutral-11">
                      {milestoneLabel(task, milestones)}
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
                  </button>
                ))}
                {columnTasks.length === 0 && !showPlaceholder ? (
                  <div className="flex flex-1 items-center justify-center px-3 py-6 text-center text-xs text-muted-foreground">
                    {t('tasks.columnEmpty')}
                  </div>
                ) : null}
              </SignalStatusCardStack>
            </div>
          );
        })}
      </div>
    </div>
  );
}
