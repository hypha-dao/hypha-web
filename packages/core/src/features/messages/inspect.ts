import 'server-only';

import {
  MatrixRequestError,
  type RoomSession,
} from '../../data-access/person-matrix';
import { findRoomBindings } from '../../data-access/signal-discussions';
import type { DataRequest } from '../../data-access/types';
import {
  humanCountOf,
  humanMembers,
  isSkippedRoomType,
  messagesChatKind,
  roomIsArchivedGroup,
  roomName,
  type MessagesChatKind,
} from './classify';

export const MESSAGES_ROOM_CAP = 200;
export const MESSAGES_CONCURRENCY = 8;

export type RawChat = {
  roomId: string;
  kind: MessagesChatKind;
  roomName: string | null;
  archived: boolean;
  memberIds: string[];
};

const isNoView = (error: unknown) =>
  error instanceof MatrixRequestError &&
  (error.status === 403 || error.status === 404);

const isBoundHyphaRoom = (bindings: {
  signalIds: readonly number[];
  sectionIds: readonly number[];
  documentIds: readonly number[];
  elsewhere: boolean;
}): boolean =>
  bindings.signalIds.length > 0 ||
  bindings.sectionIds.length > 0 ||
  bindings.documentIds.length > 0 ||
  bindings.elsewhere;

/**
 * Classify one joined room as a Messages chat. Null when it is not a DM or group (a space,
 * signal, Compass, quest, deal or untyped 1:1), or when it cannot be seen. Never joins.
 */
export async function inspectJoinedChat(
  session: RoomSession,
  roomId: string,
  {
    includeArchived,
    request,
  }: { includeArchived: boolean; request: DataRequest },
): Promise<RawChat | null> {
  try {
    const roomType = await session.roomType(roomId);
    if (isSkippedRoomType(roomType)) return null;
    // Untyped legacy Signal/space/proposal/Compass/quest/deal rooms can look like
    // groups (3+ humans). Drop those before the untyped fallback; genuine untyped
    // group chats have no Hypha binding.
    if (roomType === null) {
      const bindings = await findRoomBindings(request, { roomId });
      if (isBoundHyphaRoom(bindings)) return null;
    }
    const members = await session.joinedMembers(roomId);
    const humans = humanMembers(members);
    const kind = messagesChatKind(roomType, humanCountOf(members));
    if (!kind) return null;
    const archived =
      kind === 'group' ? await roomIsArchivedGroup(session, roomId) : false;
    if (archived && !includeArchived) return null;
    const name = kind === 'group' ? await roomName(session, roomId) : null;
    return {
      roomId,
      kind,
      roomName: name,
      archived,
      memberIds: humans.map((member) => member.userId),
    };
  } catch (error) {
    if (isNoView(error)) return null;
    throw error;
  }
}
