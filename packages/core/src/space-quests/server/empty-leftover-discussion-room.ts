import 'server-only';

import { humanDiscussionEventFromMatrixWire } from '../../matrix/human-discussion-count';
import {
  getMatrixBotAsToken,
  getMatrixHomeserverUrl,
  matrixListRoomMessages,
} from '../../matrix/server/matrix-http-client';

/**
 * True only when we can see that this Matrix room has no `m.room.message`
 * events — the overlay leftover case. Unknown / unreachable rooms are not
 * leftovers: a stored non-empty room must never be replaced.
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
    const { chunk } = await matrixListRoomMessages(room, botToken, homeserver, {
      limit: 50,
    });
    for (const item of chunk) {
      const event = humanDiscussionEventFromMatrixWire(item);
      if (event?.type === 'm.room.message' && !event.redacted) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}
