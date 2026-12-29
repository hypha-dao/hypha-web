import {
  isRejectedProposedQuest,
  type QuestRecord,
  type QuestStatus,
} from '@hypha-platform/core/client';
import { Badge } from '@hypha-platform/ui';
import { useTranslations } from 'next-intl';
import {
  OUTLINED_LIST_TAG_SIZE,
  type OutlinedListTagColor,
} from '../../common/outlined-list-tag';

/** Message key under `SpaceQuests.questStatus`. */
export function questStatusKey(
  quest: Pick<QuestRecord, 'status' | 'proposalStatus'>,
): QuestStatus | 'rejected' {
  return isRejectedProposedQuest(quest) ? 'rejected' : quest.status;
}

function questStatusColor(
  quest: Pick<QuestRecord, 'status' | 'proposalStatus'>,
): OutlinedListTagColor {
  if (isRejectedProposedQuest(quest)) return 'error';
  switch (quest.status) {
    case 'active':
      return 'success';
    case 'paused':
      return 'warn';
    case 'proposed':
      // Soft warn reads as a status chip, not a heavy black outline on light.
      return 'warn';
    default:
      return 'neutral';
  }
}

/** Soft status chip — quieter than outline so cards sit with craft chrome. */
export function QuestStatusBadge({
  quest,
}: {
  quest: Pick<QuestRecord, 'status' | 'proposalStatus'>;
}) {
  const t = useTranslations('SpaceQuests');
  return (
    <Badge
      variant="soft"
      size={OUTLINED_LIST_TAG_SIZE}
      colorVariant={questStatusColor(quest)}
      className="shrink-0 font-medium tracking-normal"
    >
      {t(`questStatus.${questStatusKey(quest)}`)}
    </Badge>
  );
}
