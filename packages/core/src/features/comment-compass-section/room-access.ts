import 'server-only';

import type { DataRequest } from '../../data-access/types';
import {
  MatrixRequestError,
  openBotMatrix,
  type PersonMatrix,
  type RoomSession,
} from '../../data-access/person-matrix';
import { findRoomBindings } from '../../data-access/signal-discussions';
import {
  discussionUnavailable,
  type RoomAccess,
} from '../signal-discussion/room-access';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import type { Failure } from '../../access/failure';
import {
  compassLinkedDocumentIds,
  isCompassRoomBinding,
} from '../../space-context/discussion-room';

export type { RoomAccess };

const isNoView = (error: unknown) =>
  error instanceof MatrixRequestError &&
  (error.status === 403 || error.status === 404);

/**
 * A Compass room, or a leftover proposal-type room from before they were unified.
 * Untyped rooms are only readable by someone already in them (same as signals).
 */
function isAllowedCompassRoomType(
  type: string | null,
  { allowUntyped }: { allowUntyped: boolean },
): boolean {
  if (type === HYPHA_ROOM_TYPES.context || type === HYPHA_ROOM_TYPES.proposal) {
    return true;
  }
  return allowUntyped && type === null;
}

/** Rule 1: the room belongs to this Compass section, and may also sit on its proposal. */
export async function checkContextRoomBinding(
  request: DataRequest,
  {
    roomId,
    sectionId,
    proposalDocumentId,
    ratifiedDocumentId,
  }: {
    roomId: string;
    sectionId: number;
    proposalDocumentId?: number | null;
    ratifiedDocumentId?: number | null;
  },
): Promise<{ ok: true } | Failure> {
  const { signalIds, sectionIds, documentIds, elsewhere } =
    await findRoomBindings(request, {
      roomId,
    });
  return isCompassRoomBinding({
    sectionId,
    linkedDocumentIds: compassLinkedDocumentIds({
      proposalDocumentId,
      ratifiedDocumentId,
    }),
    signalIds,
    sectionIds,
    documentIds,
    elsewhere,
  })
    ? { ok: true }
    : discussionUnavailable('room', 'room_not_bound');
}

/** Rule 2: the person's own access; null when they are not in the room or have no session. */
export async function personContextRoomAccess(
  person: PersonMatrix,
  roomId: string,
): Promise<Extract<RoomAccess, { as: 'person' }> | Failure | null> {
  if (person.session.kind !== 'ok') return null;
  const { session, matrixUserId } = person.session;
  try {
    if ((await session.membership(roomId, matrixUserId)) !== 'join') {
      return null;
    }
  } catch (error) {
    if (isNoView(error)) return null;
    throw error;
  }
  const type = await session.roomType(roomId);
  if (!isAllowedCompassRoomType(type, { allowUntyped: true })) {
    return discussionUnavailable('room', 'room_not_context');
  }
  return { as: 'person', matrixUserId, session };
}

/** Rule 3: the bot's access, for a person who is not in the room. */
export async function botContextRoomAccess(
  person: PersonMatrix,
  roomId: string,
): Promise<Extract<RoomAccess, { as: 'bot' }> | Failure> {
  const bot = await openBotMatrix();
  if (!bot) return discussionUnavailable('not_joined', 'bot_not_in_room');
  try {
    if ((await bot.session.membership(roomId, bot.matrixUserId)) !== 'join') {
      return discussionUnavailable('not_joined', 'bot_not_in_room');
    }
    if (
      !isAllowedCompassRoomType(await bot.session.roomType(roomId), {
        allowUntyped: false,
      })
    ) {
      return discussionUnavailable('not_joined', 'room_not_context');
    }
    for (const matrixUserId of person.matrixUserIds) {
      const membership = await bot.session.membership(roomId, matrixUserId);
      if (
        membership !== null &&
        membership !== 'invite' &&
        membership !== 'join'
      ) {
        return discussionUnavailable('removed', 'removed');
      }
    }
  } catch (error) {
    if (isNoView(error)) {
      return discussionUnavailable('not_joined', 'bot_not_in_room');
    }
    throw error;
  }
  return { as: 'bot', session: bot.session };
}
