'use client';

import type {
  QuestTaskStatus,
  QuestTaskType,
} from '@hypha-platform/core/client';
import { Badge } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useTranslations } from 'next-intl';
import { PersonAvatar } from '../../people/components/person-avatar';
import {
  OUTLINED_LIST_TAG_SIZE,
  type OutlinedListTagColor,
} from '../../common/outlined-list-tag';

const TASK_STATUS_BADGE_COLOR: Record<QuestTaskStatus, OutlinedListTagColor> = {
  todo: 'neutral',
  in_progress: 'accent',
  in_review: 'warn',
  done: 'success',
};

export function QuestTaskTypeTag({
  type,
  className,
}: {
  type: QuestTaskType;
  className?: string;
}) {
  const t = useTranslations('SpaceQuests');
  return (
    <Badge
      variant="outline"
      size={OUTLINED_LIST_TAG_SIZE}
      colorVariant="neutral"
      className={cn('max-w-full shrink-0 truncate font-medium', className)}
    >
      {t(`tasks.type.${type}`)}
    </Badge>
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
  return (
    <Badge
      variant="soft"
      size={OUTLINED_LIST_TAG_SIZE}
      colorVariant={TASK_STATUS_BADGE_COLOR[status]}
      className={cn('shrink-0 font-medium tracking-normal', className)}
    >
      {t(`tasks.status.${status}`)}
    </Badge>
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
            shape="circle"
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
