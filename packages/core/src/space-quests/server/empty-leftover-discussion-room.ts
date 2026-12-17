import 'server-only';

import {
  DISCUSSION_PAGE_CAP,
  humanDiscussionEventFromMatrixWire,
} from '../../matrix/human-discussion-count';
import {
  getMatrixBotAsToken,
  getMatrixHomeserverUrl,
  matrixListRoomMessages,
} from '../../matrix/server/matrix-http-client';

const PAGE_SIZE = 50;

/**
 * True only when we can see that this Matrix room has no `m.room.message`
 * events — the overlay leftover case. Unknown / unreachable rooms, a
 * truncated walk, and rooms that already have messages are not leftovers:
 * a stored non-empty room must never be replaced.
 */
export async function isEmptyLeftoverDiscussionRoom(
  roomId: string | null | undefined,
): Promise<boolean> {
  const room = roomId?.trim() ?? '';
  if (!room) return true;
  const botToken = getMatrixBotAsToken();
  const homeserver = getMatrixHomeserverUrl();
  if (!botToken || !homeserver) return false;
  try {
    const seenTokens = new Set<string>();
    let from: string | undefined;
    for (let page = 0; page < DISCUSSION_PAGE_CAP; page += 1) {
      const batch = await matrixListRoomMessages(room, botToken, homeserver, {
        limit: PAGE_SIZE,
        from,
      });
      for (const item of batch.chunk) {
        const event = humanDiscussionEventFromMatrixWire(item);
        if (event?.type === 'm.room.message' && !event.redacted) {
          return false;
        }
      }
      const next = batch.end?.trim();
      if (!next || batch.chunk.length === 0 || seenTokens.has(next)) {
        return true;
      }
      seenTokens.add(next);
      from = next;
    }
    return false;
  } catch {
    return false;
  }
}
