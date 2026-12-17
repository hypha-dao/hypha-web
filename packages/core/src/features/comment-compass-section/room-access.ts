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

export type { RoomAccess };

const isNoView = (error: unknown) =>
  error instanceof MatrixRequestError &&
  (error.status === 403 || error.status === 404);

/** Rule 1: the room belongs to this Compass section and to nothing else. */
export async function checkContextRoomBinding(
  request: DataRequest,
  { roomId, sectionId }: { roomId: string; sectionId: number },
): Promise<{ ok: true } | Failure> {
  const { signalIds, sectionIds, elsewhere } = await findRoomBindings(request, {
    roomId,
  });
  return !elsewhere &&
    signalIds.length === 0 &&
    sectionIds.length === 1 &&
    sectionIds[0] === sectionId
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
  if (type !== null && type !== HYPHA_ROOM_TYPES.context) {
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
    if ((await bot.session.roomType(roomId)) !== HYPHA_ROOM_TYPES.context) {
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
