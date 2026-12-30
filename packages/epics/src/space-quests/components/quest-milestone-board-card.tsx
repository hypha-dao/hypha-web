'use client';

import {
  formatQuestCalendarDate,
  type SpaceTaskBoardMilestone,
} from '@hypha-platform/core/client';
import { Badge } from '@hypha-platform/ui';
import { useLocale, useTranslations } from 'next-intl';
import { OUTLINED_LIST_TAG_SIZE } from '../../common/outlined-list-tag';
import { PersonAvatar } from '../../people/components/person-avatar';
import { QUEST_TASK_CARD_CLASS } from './quest-task-card';

export { QUEST_TASK_CARD_CLASS as QUEST_MILESTONE_BOARD_CARD_CLASS };

/** Card body for a milestone on the space-wide Task Board. */
export function QuestMilestoneBoardCardContent({
  milestone,
}: {
  milestone: SpaceTaskBoardMilestone;
}) {
  const t = useTranslations('SpaceQuests');
  const locale = useLocale();
  const dueDate = milestone.dueDate?.trim()
    ? formatQuestCalendarDate(milestone.dueDate, locale).trim()
    : '';
  const ownerName = milestone.ownerName?.trim() || '';

  return (
    <>
      <p className="line-clamp-2 text-sm font-medium text-foreground">
        {milestone.name}
      </p>
      <p className="mt-1 truncate text-[11px] text-neutral-11">
        {dueDate
          ? t('taskBoard.dueDate', { date: dueDate })
          : `M${milestone.order}`}
      </p>
      <div className="mt-auto flex items-end justify-between gap-2 pt-3">
        <Badge
          variant="outline"
          size={OUTLINED_LIST_TAG_SIZE}
          colorVariant="accent"
          className="max-w-full shrink-0 truncate font-medium"
        >
          {t('taskBoard.milestoneTag')}
        </Badge>
        {ownerName && milestone.ownerPersonId != null ? (
          <PersonAvatar
            size="sm"
            shape="circle"
            showPresence={false}
            userName={ownerName}
            personId={milestone.ownerPersonId}
          />
        ) : null}
      </div>
    </>
  );
}
