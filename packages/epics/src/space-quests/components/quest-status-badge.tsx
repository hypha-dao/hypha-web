import {
  isRejectedProposedQuest,
  type QuestRecord,
  type QuestStatus,
} from '@hypha-platform/core/client';
import { Badge } from '@hypha-platform/ui';
import {
  OUTLINED_LIST_TAG_SIZE,
  type OutlinedListTagColor,
} from '../../common/outlined-list-tag';

function statusLabel(status: QuestStatus): string {
  switch (status) {
    case 'proposed':
      return 'On voting';
    case 'paused':
      return 'Paused';
    case 'completed':
      return 'Completed';
    case 'archived':
      return 'Archived';
    default:
      return 'Active';
  }
}

export function questStatusTag(
  quest: Pick<QuestRecord, 'status' | 'proposalStatus'>,
): string {
  if (isRejectedProposedQuest(quest)) return 'Rejected';
  return statusLabel(quest.status);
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
  return (
    <Badge
      variant="soft"
      size={OUTLINED_LIST_TAG_SIZE}
      colorVariant={questStatusColor(quest)}
      className="shrink-0 font-medium tracking-normal"
    >
      {questStatusTag(quest)}
    </Badge>
  );
}
