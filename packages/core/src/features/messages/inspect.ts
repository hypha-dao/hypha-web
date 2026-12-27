import 'server-only';

import {
  MatrixRequestError,
  type RoomSession,
} from '../../data-access/person-matrix';
import { findRoomBindings } from '../../data-access/signal-discussions';
import type { MessageInboxContext } from '../../data-access/message-inbox';
import type { DataRequest } from '../../data-access/types';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import {
  channelIsRelevant,
  channelHasRecentActivity,
  classifyInboxRoom,
  kindNeedsAnyMessage,
  kindNeedsRecentActivity,
  type ChatPlace,
  type MessagesInboxKind,
} from './inbox';
import {
  humanCountOf,
  humanMembers,
  roomIsArchivedGroup,
  roomName,
} from './classify';

/** Match `JOINED_ROOM_LABEL_LIMIT`: the Messages UI labels up to 500 joined rooms. */
export const MESSAGES_ROOM_CAP = 500;
export const MESSAGES_CONCURRENCY = 8;

export type RawChat = {
  roomId: string;
  kind: MessagesInboxKind;
  roomName: string | null;
  archived: boolean;
  memberIds: string[];
  place: ChatPlace;
};

export type InspectOptions = {
  includeArchived: boolean;
  request: DataRequest;
  inbox: MessageInboxContext;
  now: number;
  /**
   * When true, hide quiet space/ecosystem rooms and empty proposal/Compass/Pipeline
   * rooms, matching the Messages list. Message reads skip this: the time window is
   * at most 7 days, which is already inside the list's three-month activity window.
   */
  matchListVisibility: boolean;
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

async function roomAliases(
  session: RoomSession,
  roomId: string,
): Promise<string[]> {
  const [canonical, listed] = await Promise.all([
    session.state(roomId, 'm.room.canonical_alias'),
    session.state(roomId, 'm.room.aliases'),
  ]);
  const out: string[] = [];
  const alias =
    canonical && typeof canonical === 'object' && !Array.isArray(canonical)
      ? (canonical as { alias?: unknown }).alias
      : null;
  if (typeof alias === 'string' && alias.trim()) out.push(alias);
  const aliases =
    listed && typeof listed === 'object' && !Array.isArray(listed)
      ? (listed as { aliases?: unknown }).aliases
      : null;
  if (Array.isArray(aliases)) {
    for (const value of aliases) {
      if (typeof value === 'string' && value.trim()) out.push(value);
    }
  }
  return out;
}

async function lastMessageTs(
  session: RoomSession,
  roomId: string,
): Promise<number | null> {
  const batch = await session.messages(roomId, { limit: 1 });
  const event = batch.chunk[0];
  if (!event || typeof event !== 'object' || Array.isArray(event)) return null;
  const ts = (event as { origin_server_ts?: unknown }).origin_server_ts;
  return typeof ts === 'number' && Number.isFinite(ts) && ts > 0 ? ts : null;
}

/**
 * Classify one joined room as a Messages chat. Null when it is not in the
 * Messages inbox, or when it cannot be seen. Never joins.
 */
export async function inspectJoinedChat(
  session: RoomSession,
  roomId: string,
  { includeArchived, request, inbox, now, matchListVisibility }: InspectOptions,
): Promise<RawChat | null> {
  try {
    const roomType = await session.roomType(roomId);
    const aliases =
      roomType === null ||
      roomType === HYPHA_ROOM_TYPES.ecosystem ||
      roomType === HYPHA_ROOM_TYPES.spacePublic
        ? await roomAliases(session, roomId)
        : [];
    const classified = classifyInboxRoom({
      roomId,
      roomType,
      aliases,
      inbox,
    });
    if (classified === null) return null;

    if (classified.kind === 'untyped') {
      const bindings = await findRoomBindings(request, { roomId });
      if (isBoundHyphaRoom(bindings)) return null;
      const members = await session.joinedMembers(roomId);
      const fallback = classifyInboxRoom({
        roomId,
        roomType: null,
        aliases,
        inbox,
        humanCount: humanCountOf(members),
      });
      if (fallback === null || fallback.kind === 'untyped') return null;
      if (fallback.kind !== 'dm' && fallback.kind !== 'group') return null;
      const archived =
        fallback.kind === 'group'
          ? await roomIsArchivedGroup(session, roomId)
          : false;
      if (archived && !includeArchived) return null;
      const name =
        fallback.kind === 'group' ? await roomName(session, roomId) : null;
      return {
        roomId,
        kind: fallback.kind,
        roomName: name,
        archived,
        memberIds: humanMembers(members).map((member) => member.userId),
        place: fallback.place,
      };
    }

    const kind = classified.kind;
    if (!channelIsRelevant(kind, roomId, inbox, classified.place)) return null;

    if (kind === 'dm' || kind === 'group') {
      const members = await session.joinedMembers(roomId);
      const archived =
        kind === 'group' ? await roomIsArchivedGroup(session, roomId) : false;
      if (archived && !includeArchived) return null;
      const name = kind === 'group' ? await roomName(session, roomId) : null;
      return {
        roomId,
        kind,
        roomName: name,
        archived,
        memberIds: humanMembers(members).map((member) => member.userId),
        place: classified.place,
      };
    }

    if (matchListVisibility) {
      if (kindNeedsRecentActivity(kind) || kindNeedsAnyMessage(kind)) {
        const lastTs = await lastMessageTs(session, roomId);
        if (kindNeedsAnyMessage(kind) && lastTs == null) return null;
        if (
          kindNeedsRecentActivity(kind) &&
          !channelHasRecentActivity(lastTs, now)
        ) {
          return null;
        }
      }
    }

    const name = await roomName(session, roomId);
    return {
      roomId,
      kind,
      roomName: name,
      archived: false,
      memberIds: [],
      place: classified.place,
    };
  } catch (error) {
    if (isNoView(error)) return null;
    throw error;
  }
}
