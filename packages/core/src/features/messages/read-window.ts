import 'server-only';

import type { RoomSession } from '../../data-access/person-matrix';
import {
  projectDiscussion,
  type DiscussionMessage,
} from '../signal-discussion/messages';
import { isInWindow, type TimeWindow } from './window';

export const MESSAGES_READ_MAX = 500;
const ROOM_PAGE = 100;
const ROOM_PAGES_MAX = 8;

export type WindowMessage = DiscussionMessage & { roomId: string };

/**
 * Messages of one room inside `window`, newest first, walking `/messages` backwards.
 * Caps how many events one call will read. Replacement (edit) events are kept even
 * when they fall outside the window so projection can apply them to originals.
 */
export async function readRoomWindow(
  session: RoomSession,
  roomId: string,
  window: TimeWindow,
  remaining: number,
): Promise<{ messages: WindowMessage[]; truncated: boolean }> {
  if (remaining <= 0) return { messages: [], truncated: true };
  const events: unknown[] = [];
  const tokens = new Set<string>();
  let from: string | undefined;
  let more = false;
  let inWindowCount = 0;
  for (let page = 0; page < ROOM_PAGES_MAX; page += 1) {
    const batch = await session.messages(roomId, {
      limit: ROOM_PAGE,
      ...(from !== undefined ? { from } : {}),
    });
    for (const event of batch.chunk) {
      if (isReplacement(event)) {
        events.push(event);
        continue;
      }
      const ts = eventTs(event);
      if (ts > window.untilMs || ts < window.sinceMs) continue;
      events.push(event);
      inWindowCount += 1;
    }
    if (!batch.end) {
      more = false;
      break;
    }
    if (tokens.has(batch.end) || inWindowCount >= remaining) {
      more = true;
      break;
    }
    tokens.add(batch.end);
    from = batch.end;
    more = true;
  }
  const { messages } = projectDiscussion(events);
  const inWindow = messages.filter((message) =>
    isInWindow(message.sentAt.getTime(), window),
  );
  return {
    messages: inWindow.slice(0, remaining).map((message) => ({
      ...message,
      roomId,
    })),
    truncated: more || inWindow.length > remaining,
  };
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
