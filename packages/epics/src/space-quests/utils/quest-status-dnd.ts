/**
 * Shared status-column drag helpers for the quest Task Board and the
 * space-wide Task Board. Both use the same HTML5 drag MIME and column
 * over/leave behavior as Signals.
 */
import {
  getSignalDragSlug,
  handleColumnDragOver,
  isDragLeaveColumn,
  setSignalDragData,
} from '../../coherence/utils/signal-dnd-utils';

export { handleColumnDragOver, isDragLeaveColumn };

const MILESTONE_DRAG_PREFIX = 'milestone:';

/** Task cards keep the plain slug MIME the quest board already uses. */
export function setTaskStatusDragData(
  event: React.DragEvent<HTMLElement>,
  taskSlug: string,
): void {
  setSignalDragData(event, taskSlug);
}

export function getTaskStatusDragSlug(
  event: React.DragEvent<HTMLElement>,
  fallbackSlug?: string | null,
): string | null {
  const raw = getSignalDragSlug(event, fallbackSlug);
  if (!raw || raw.startsWith(MILESTONE_DRAG_PREFIX)) return null;
  return raw;
}

export function setMilestoneStatusDragData(
  event: React.DragEvent<HTMLElement>,
  milestoneId: number,
): void {
  setSignalDragData(event, `${MILESTONE_DRAG_PREFIX}${milestoneId}`);
}

export function getMilestoneStatusDragId(
  event: React.DragEvent<HTMLElement>,
  fallbackId?: number | null,
): number | null {
  const raw = getSignalDragSlug(
    event,
    fallbackId != null ? `${MILESTONE_DRAG_PREFIX}${fallbackId}` : null,
  );
  if (!raw?.startsWith(MILESTONE_DRAG_PREFIX)) return null;
  const id = Number(raw.slice(MILESTONE_DRAG_PREFIX.length));
  return Number.isFinite(id) ? id : null;
}
