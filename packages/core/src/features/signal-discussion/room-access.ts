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
  failure,
  type DiscussionReason,
  type Failure,
} from '../../access/failure';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';

/**
 * Who may reach a signal's room, and how (#2610 batch 3). The space and the signal were checked
 * before; this decides about the ROOM, whose id is only a value stored on the signal:
 *
 *   1. exactly one record points at the room: this signal. A room shared with another signal, a
 *      space, a proposal, a context section or a quest is refused, whoever asks;
 *   2. the person is in the room: they act as themselves, and Matrix decides what they see. The
 *      room must be a signal room, or a room from before rooms had a type;
 *   3. otherwise Hypha's bot may be used (a read-only preview, or the join before a comment), only
 *      when the bot is already in the room, the room is marked as a signal room, and the room does
 *      not say that an account of the person left it or was removed from it. The caller has checked
 *      that the person is a member or delegate of the space on chain.
 *
 * Anything that cannot be established refuses.
 */
export type RoomAccess =
  | { as: 'person'; matrixUserId: string; session: RoomSession }
  | { as: 'bot'; session: RoomSession };

/** Why a discussion cannot be reached: fixed words, each with its own text at the edge. */
export type DiscussionBlock =
  | 'not_started'
  | 'not_linked'
  | 'members_only'
  | 'not_joined'
  | 'removed'
  | 'room'
  | 'send_refused'
  | 'send_unknown';

export const discussionUnavailable = (
  field: DiscussionBlock,
  reason?: DiscussionReason,
): Failure =>
  failure('discussion_unavailable', 'This discussion is not available.', {
    field,
    ...(reason ? { reason } : {}),
  });

/** True when the session's account has no view of the room (it is not in it). */
const isNoView = (error: unknown) =>
  error instanceof MatrixRequestError &&
  (error.status === 403 || error.status === 404);

/** Rule 1: the room belongs to this signal and to nothing else. */
export async function checkRoomBinding(
  request: DataRequest,
  { roomId, signalId }: { roomId: string; signalId: number },
): Promise<{ ok: true } | Failure> {
  const { signalIds, sectionIds, documentIds, elsewhere } =
    await findRoomBindings(request, {
      roomId,
    });
  return !elsewhere &&
    sectionIds.length === 0 &&
    (documentIds?.length ?? 0) === 0 &&
    signalIds.length === 1 &&
    signalIds[0] === signalId
    ? { ok: true }
    : discussionUnavailable('room', 'room_not_bound');
}

/** Rule 2: the person's own access; null when they are not in the room or have no session. */
export async function personRoomAccess(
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
  if (type !== null && type !== HYPHA_ROOM_TYPES.signal) {
    return discussionUnavailable('room', 'room_not_signal');
  }
  return { as: 'person', matrixUserId, session };
}

/** Rule 3: the bot's access, for a person who is not in the room. */
export async function botRoomAccess(
  person: PersonMatrix,
  roomId: string,
): Promise<Extract<RoomAccess, { as: 'bot' }> | Failure> {
  const bot = await openBotMatrix();
  if (!bot) return discussionUnavailable('not_joined', 'bot_not_in_room');
  try {
    if ((await bot.session.membership(roomId, bot.matrixUserId)) !== 'join') {
      return discussionUnavailable('not_joined', 'bot_not_in_room');
    }
    if ((await bot.session.roomType(roomId)) !== HYPHA_ROOM_TYPES.signal) {
      return discussionUnavailable('not_joined', 'room_not_signal');
    }
    for (const matrixUserId of person.matrixUserIds) {
      const membership = await bot.session.membership(roomId, matrixUserId);
      // `leave` covers being removed. An account of another environment may be in the room, and an
      // account whose token is no longer valid too: that is no refusal.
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
