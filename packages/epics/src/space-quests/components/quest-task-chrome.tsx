'use client';

import {
  QUEST_TASK_STATUS_COLORS,
  type QuestTaskStatus,
  type QuestTaskType,
} from '@hypha-platform/core/client';
import { cn } from '@hypha-platform/ui-utils';
import { useTranslations } from 'next-intl';
import { PersonAvatar } from '../../people/components/person-avatar';

export function QuestTaskTypeTag({
  type,
  className,
}: {
  type: QuestTaskType;
  className?: string;
}) {
  const t = useTranslations('SpaceQuests');
  return (
    <span
      className={cn(
        'inline-flex max-w-full truncate border border-border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-neutral-11',
        className,
      )}
    >
      {t(`tasks.type.${type}`)}
    </span>
  );
}

export function QuestTaskStatusBadge({
  status,
  className,
}: {
  status: QuestTaskStatus;
  className?: string;
}) {
  const t = useTranslations('SpaceQuests');
  const color = QUEST_TASK_STATUS_COLORS[status];
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center px-2 py-0.5 text-[11px] font-semibold',
        className,
      )}
      style={{ color, backgroundColor: `${color}18` }}
    >
      {t(`tasks.status.${status}`)}
    </span>
  );
}

export function QuestTaskAssigneeAvatars({
  assignees,
  max = 4,
}: {
  assignees: ReadonlyArray<{
    personId: number;
    name: string;
    avatarUrl: string | null;
  }>;
  max?: number;
}) {
  if (assignees.length === 0) return null;
  const shown = assignees.slice(0, max);
  const extra = assignees.length - shown.length;
  return (
    <span className="inline-flex items-center">
      {shown.map((assignee, index) => (
        <span
          key={assignee.personId}
          className={cn('inline-flex', index > 0 && '-ml-1.5')}
        >
          <PersonAvatar
            size="sm"
            shape="square"
            showPresence={false}
            avatarSrc={assignee.avatarUrl ?? undefined}
            userName={assignee.name}
            personId={assignee.personId}
          />
        </span>
      ))}
      {extra > 0 ? (
        <span className="ml-1 text-[10px] font-medium text-neutral-11">
          +{extra}
        </span>
      ) : null}
    </span>
  );
}

export function QuestTaskProgressBar({
  done,
  total,
  className,
}: {
  done: number;
  total: number;
  className?: string;
}) {
  const percent = total <= 0 ? 0 : Math.round((done / total) * 100);
  return (
    <span
      className={cn(
        'relative block h-1 w-14 overflow-hidden bg-neutral-4',
        className,
      )}
      aria-hidden
    >
      <span
        className="absolute inset-y-0 left-0 bg-foreground/70"
        style={{ width: `${percent}%` }}
      />
    </span>
  );
}
