import {
  GROUP_ROOM_ARCHIVED_STATE,
  isGroupRoomArchivedContent,
  peopleConversationKind,
} from '../../matrix/group-room';
import {
  countHumanMatrixMembers,
  isHyphaBotMatrixIdentity,
} from '../../matrix/matrix-member-display';
import type {
  JoinedMember,
  RoomSession,
} from '../../matrix/server/room-session';
import type { MessagesInboxKind } from './inbox';

/** Direct subset of MessagesInboxKind. */
export type MessagesChatKind = Extract<MessagesInboxKind, 'dm' | 'group'>;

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
