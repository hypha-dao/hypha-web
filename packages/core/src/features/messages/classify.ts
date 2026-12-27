import {
  GROUP_ROOM_ARCHIVED_STATE,
  isGroupRoomArchivedContent,
  peopleConversationKind,
} from '../../matrix/group-room';
import {
  countHumanMatrixMembers,
  isHyphaBotMatrixIdentity,
} from '../../matrix/matrix-member-display';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import type {
  JoinedMember,
  RoomSession,
} from '../../matrix/server/room-session';

/** A Messages conversation the person can see: a direct message or a group chat. */
export type MessagesChatKind = 'dm' | 'group';

const SKIP_TYPES = new Set<string>(
  Object.values(HYPHA_ROOM_TYPES).filter(
    (type) => type !== HYPHA_ROOM_TYPES.dm && type !== HYPHA_ROOM_TYPES.group,
  ),
);

export function isSkippedRoomType(roomType: string | null): boolean {
  return roomType !== null && SKIP_TYPES.has(roomType);
}

export function messagesChatKind(
  roomType: string | null,
  humanCount: number,
  flags?: { createdAsGroup?: boolean },
): MessagesChatKind | null {
  const kind = peopleConversationKind(roomType, humanCount, flags);
  if (kind === 'group') return 'group';
  if (kind === 'person') return 'dm';
  return null;
}

export function humanMembers(members: readonly JoinedMember[]): JoinedMember[] {
  return members.filter((member) => !isHyphaBotMatrixIdentity(member.userId));
}

export async function roomIsArchivedGroup(
  session: RoomSession,
  roomId: string,
): Promise<boolean> {
  const content = await session.state(roomId, GROUP_ROOM_ARCHIVED_STATE);
  return isGroupRoomArchivedContent(content);
}

export async function roomName(
  session: RoomSession,
  roomId: string,
): Promise<string | null> {
  const content = await session.state(roomId, 'm.room.name');
  const name = typeof content?.name === 'string' ? content.name.trim() : '';
  return name || null;
}

export function humanCountOf(members: readonly JoinedMember[]): number {
  return countHumanMatrixMembers(members.map((member) => member.userId));
}
