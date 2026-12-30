import 'server-only';

import type { RoomSession } from '../../data-access/person-matrix';
import {
  projectDiscussion,
  type DiscussionMessage,
} from '../signal-discussion/messages';
import type { RecentMessages } from './snapshot';
import { isInWindow, type TimeWindow } from './window';

export const MESSAGES_READ_MAX = 500;
const ROOM_PAGE = 100;
const ROOM_PAGES_MAX = 8;
/**
 * This many messages in a row from before the window mean that the rest is older too. One alone does
 * not: the order of a room is the order of arrival, and a message can carry an earlier time.
 */
const SETTLED_EVENTS = 10;

export type WindowMessage = DiscussionMessage & { roomId: string };

/** Whether `events`, newest first, end with enough messages from before the window. */
function reachesBefore(
  events: readonly unknown[],
  { sinceMs }: TimeWindow,
): boolean {
  return (
    events.length >= SETTLED_EVENTS &&
    events.slice(-SETTLED_EVENTS).every((event) => eventTs(event) < sinceMs)
  );
}

const covers = (recent: RecentMessages, window: TimeWindow): boolean =>
  recent.complete || reachesBefore(recent.events, window);

/** True when `/sync` already shows that the room has no message in the window. */
export function isQuietIn(
  recent: RecentMessages | undefined,
  window: TimeWindow,
): boolean {
  return (
    recent !== undefined &&
    covers(recent, window) &&
    !recent.events.some((event) => isInWindow(eventTs(event), window))
  );
}

const inWindowOf = (events: readonly unknown[], window: TimeWindow) =>
  projectDiscussion(events).messages.filter((message) =>
    isInWindow(message.sentAt.getTime(), window),
  );

/**
 * Messages of one room inside `window`, newest first. The messages `/sync` brought (`recent`) are
 * the answer when they cover the window or fill the budget; otherwise the room is read, walking
 * `/messages` backwards.
 * Caps how many events one call will read. Replacement (edit) events are kept even
 * when they fall outside the window so projection can apply them to originals.
 */
export async function readRoomWindow(
  session: RoomSession,
  roomId: string,
  window: TimeWindow,
  remaining: number,
  recent?: RecentMessages,
): Promise<{ messages: WindowMessage[]; truncated: boolean }> {
  if (remaining <= 0) return { messages: [], truncated: true };
  const result = (messages: DiscussionMessage[], more: boolean) => ({
    messages: messages
      .slice(0, remaining)
      .map((message) => ({ ...message, roomId })),
    truncated: more || messages.length > remaining,
  });
  if (recent) {
    const found = inWindowOf(recent.events, window);
    const covered = covers(recent, window);
    if (covered || found.length >= remaining) return result(found, !covered);
  }
  const walked: unknown[] = [];
  const events: unknown[] = [];
  const tokens = new Set<string>();
  let from: string | undefined;
  let more = false;
  let inWindow: DiscussionMessage[] = [];
  for (let page = 0; page < ROOM_PAGES_MAX; page += 1) {
    const batch = await session.messages(roomId, {
      limit: ROOM_PAGE,
      ...(from !== undefined ? { from } : {}),
    });
    walked.push(...batch.chunk);
    for (const event of batch.chunk) {
      if (isReplacement(event)) {
        events.push(event);
        continue;
      }
      const ts = eventTs(event);
      if (ts > window.untilMs || ts < window.sinceMs) continue;
      events.push(event);
    }
    inWindow = inWindowOf(events, window);
    if (!batch.end || reachesBefore(walked, window)) {
      more = false;
      break;
    }
    if (tokens.has(batch.end) || inWindow.length >= remaining) {
      more = true;
      break;
    }
    tokens.add(batch.end);
    from = batch.end;
    more = true;
  }
  return result(inWindow, more);
}

function eventTs(value: unknown): number {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 0;
  const ts = (value as { origin_server_ts?: unknown }).origin_server_ts;
  return typeof ts === 'number' ? ts : 0;
}

function isReplacement(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const content = (value as { content?: unknown }).content;
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    return false;
  }
  const relates = (content as { 'm.relates_to'?: unknown })['m.relates_to'];
  if (!relates || typeof relates !== 'object' || Array.isArray(relates)) {
    return false;
  }
  return (relates as { rel_type?: unknown }).rel_type === 'm.replace';
}
