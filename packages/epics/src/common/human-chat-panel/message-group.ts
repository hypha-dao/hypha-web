import { asTimelineDate } from './human-chat-timeline-order';

/**
 * How long successive messages from the same author stay in one block.
 * Discord uses 7 minutes. Slack uses 5. Element keeps going until the author
 * or the day changes. Seven minutes matches Discord: a burst reads as one
 * turn, and a real pause starts a new block with its own name and time.
 */
export const MESSAGE_GROUP_GAP_MS = 7 * 60 * 1000;

export type MessageGroupCandidate = {
  role: 'user' | 'member';
  isSynthetic?: boolean;
  senderMatrixId?: string;
  senderName?: string;
  agentSpecialistId?: string;
  timestamp?: Date | string | number;
  /** A reply quote needs the avatar, so it always opens a block. */
  replyTo?: unknown;
};

export type TimelineGroupSlot<
  T extends MessageGroupCandidate = MessageGroupCandidate,
> = { kind: 'break' } | { kind: 'message'; message: T };

function timestampMs(value: MessageGroupCandidate['timestamp']): number | null {
  const date = asTimelineDate(value);
  return date ? date.getTime() : null;
}

function localDayKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/**
 * Identity for grouping. Specialists win over the shared agent MXID so two
 * agents in one room do not collapse into each other. Synthetic rows (welcome,
 * upload progress) never join a block.
 */
export function messageGroupAuthorKey(
  message: MessageGroupCandidate,
): string | null {
  if (message.isSynthetic) return null;
  if (message.agentSpecialistId) return `agent:${message.agentSpecialistId}`;
  if (message.senderMatrixId) return `mx:${message.senderMatrixId}`;
  if (message.role === 'user') return 'self';
  const name = message.senderName?.trim();
  if (name) return `name:${name}`;
  return null;
}

/**
 * True when `current` should hide its avatar and name and sit tight under
 * `previous`. A date rule, unread rule, or any other break between them is
 * `separated`.
 */
export function isMessageGroupContinuation(
  previous: MessageGroupCandidate | null | undefined,
  current: MessageGroupCandidate,
  options?: { separated?: boolean },
): boolean {
  if (!previous || options?.separated) return false;
  if (current.isSynthetic || previous.isSynthetic) return false;
  if (current.replyTo) return false;
  const author = messageGroupAuthorKey(current);
  const previousAuthor = messageGroupAuthorKey(previous);
  if (!author || author !== previousAuthor) return false;
  const currentMs = timestampMs(current.timestamp);
  const previousMs = timestampMs(previous.timestamp);
  if (currentMs == null || previousMs == null) return false;
  const gap = currentMs - previousMs;
  if (gap < 0 || gap > MESSAGE_GROUP_GAP_MS) return false;
  if (localDayKey(currentMs) !== localDayKey(previousMs)) return false;
  return true;
}

/** Parallel to `slots`: true when that message continues the previous block. */
export function messageGroupContinuations<T extends MessageGroupCandidate>(
  slots: readonly TimelineGroupSlot<T>[],
): boolean[] {
  const grouped: boolean[] = [];
  let previous: T | null = null;
  let separated = false;
  for (const slot of slots) {
    if (slot.kind === 'break') {
      grouped.push(false);
      separated = true;
      continue;
    }
    grouped.push(
      isMessageGroupContinuation(previous, slot.message, { separated }),
    );
    previous = slot.message;
    separated = false;
  }
  return grouped;
}
