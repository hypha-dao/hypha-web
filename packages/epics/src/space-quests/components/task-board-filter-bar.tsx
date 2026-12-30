'use client';

import {
  QUEST_TASK_STATUSES,
  QUEST_TASK_TYPES,
  type SpaceTaskBoardLane,
} from '@hypha-platform/core/client';
import {
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@hypha-platform/ui';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import {
  SPACE_TASK_BOARD_KINDS,
  TASK_BOARD_FILTER_ALL,
  taskBoardAssignees,
  type SpaceTaskBoardFilters,
  type SpaceTaskBoardKind,
} from '../utils/task-board-filters';
import {
  QUEST_TASK_FILTER_CONTROL_CLASS,
  QuestTaskFilterField,
} from './quest-task-filter-field';

function FilterSelect({
  label,
  testId,
  value,
  onChange,
  allOption = true,
  children,
}: {
  label: string;
  testId: string;
  value: string;
  onChange: (value: string) => void;
  allOption?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations('SpaceQuests');
  return (
    <QuestTaskFilterField label={label}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          className={QUEST_TASK_FILTER_CONTROL_CLASS}
          data-testid={testId}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {allOption ? (
            <SelectItem value={TASK_BOARD_FILTER_ALL}>
              {t('tasks.filterAll')}
            </SelectItem>
          ) : null}
          {children}
        </SelectContent>
      </Select>
    </QuestTaskFilterField>
  );
}

/** Filters for the space-wide Task Board, including tasks vs milestones. */
export function TaskBoardFilterBar({
  lanes,
  filters,
  onChange,
}: {
  /** Every lane on the board, before filtering. */
  lanes: readonly SpaceTaskBoardLane[];
  filters: SpaceTaskBoardFilters;
  onChange: (patch: Partial<SpaceTaskBoardFilters>) => void;
}) {
  const t = useTranslations('SpaceQuests');
  return (
    <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      <FilterSelect
        label={t('taskBoard.kindLabel')}
        testId="task-board-filter-kind"
        value={filters.kind}
        allOption={false}
        onChange={(kind) => onChange({ kind: kind as SpaceTaskBoardKind })}
      >
        {SPACE_TASK_BOARD_KINDS.map((kind) => (
          <SelectItem key={kind} value={kind}>
            {t(`taskBoard.kind.${kind}`)}
          </SelectItem>
        ))}
      </FilterSelect>
      <FilterSelect
        label={t('tasks.assignee')}
        testId="task-board-filter-assignee"
        value={filters.assignee}
        onChange={(assignee) => onChange({ assignee })}
      >
        {taskBoardAssignees(lanes).map((person) => (
          <SelectItem key={person.personId} value={String(person.personId)}>
            {person.name}
          </SelectItem>
        ))}
      </FilterSelect>
      <FilterSelect
        label={t('tasks.questLabel')}
        testId="task-board-filter-quest"
        value={filters.quest}
        onChange={(quest) => onChange({ quest })}
      >
        {lanes.map((lane) => (
          <SelectItem key={lane.id} value={lane.slug}>
            {lane.name}
          </SelectItem>
        ))}
      </FilterSelect>
      <FilterSelect
        label={t('tasks.status.label')}
        testId="task-board-filter-status"
        value={filters.status}
        onChange={(status) => onChange({ status })}
      >
        {QUEST_TASK_STATUSES.map((status) => (
          <SelectItem key={status} value={status}>
            {t(`tasks.status.${status}`)}
          </SelectItem>
        ))}
      </FilterSelect>
      <FilterSelect
        label={t('tasks.type.label')}
        testId="task-board-filter-type"
        value={filters.type}
        onChange={(type) => onChange({ type })}
      >
        {QUEST_TASK_TYPES.map((type) => (
          <SelectItem key={type} value={type}>
            {t(`tasks.type.${type}`)}
          </SelectItem>
        ))}
      </FilterSelect>
      <div className="col-span-2 min-w-0 sm:col-span-1">
        <QuestTaskFilterField label={t('tasks.search')}>
          <Input
            value={filters.q}
            onChange={(event) => onChange({ q: event.target.value })}
            placeholder={t('taskBoard.searchPlaceholder')}
            className={QUEST_TASK_FILTER_CONTROL_CLASS}
            data-testid="task-board-filter-search"
          />
        </QuestTaskFilterField>
      </div>
    </div>
  );
}
