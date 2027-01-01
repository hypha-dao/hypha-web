import 'server-only';

import {
  MatrixRequestError,
  type RoomSession,
  type SyncedRoom,
} from '../../data-access/person-matrix';
import {
  getMessageInboxContext,
  type MessageInboxContext,
} from '../../data-access/message-inbox';
import { findBoundRoomIds } from '../../data-access/signal-discussions';
import { roomSpaceAccessFor } from '../../access/room-space-access';
import type { ReadCtx } from '../../data-access/types';
import { GROUP_ROOM_ARCHIVED_STATE } from '../../matrix/group-room';
import {
  classifyInboxRoom,
  EMPTY_INBOX,
  inboxKindForRoomType,
  matchesInboxContext,
  type MessagesInboxContextFilter,
  type MessagesInboxKind,
} from './inbox';
import { MESSAGES_ROOM_CAP, roomAliases } from './inspect';
import { MESSAGES_SYNC_TIMEOUT_MS, readErrorFields } from './room-reads';

/**
 * Messages of each room that one `/sync` brings. Above the per-room floor of a messages read, most
 * rooms are then answered without a request of their own.
 */
export const SYNC_MESSAGES_PER_ROOM = 50;

const HISTORY_VISIBILITY = 'm.room.history_visibility';
/** State that classifying a room reads. */
const SYNC_STATE_TYPES = [
  'm.room.create',
  'm.room.name',
  'm.room.canonical_alias',
  'm.room.aliases',
  GROUP_ROOM_ARCHIVED_STATE,
  HISTORY_VISIBILITY,
];

/** The latest messages of one room, newest first. */
export type RecentMessages = {
  events: readonly unknown[];
  /** True when the room has no older message the person can see. */
  complete: boolean;
};

export type InboxSnapshot = {
  recent(roomId: string): RecentMessages | undefined;
  joinedCount(roomId: string): number | null | undefined;
  /** Whether a record points at the room; undefined when that was not looked up. */
  isBound(roomId: string): boolean | undefined;
};

/**
 * Dendrite leaves out events the person may not see and then answers `limited: false`, even when
 * older ones exist that they may. With shared history nothing is ever left out.
 */
function isComplete(room: SyncedRoom): boolean {
  if (room.limited) return false;
  const visibility = room.state.get(HISTORY_VISIBILITY)?.history_visibility;
  return (
    visibility === undefined ||
    visibility === 'shared' ||
    visibility === 'world_readable'
  );
}

/** Everyone in the room, when the summary names them all; null when it does not. */
function membersInSummary(room: SyncedRoom, self: string): string[] | null {
  if (room.joinedCount === 1) return [self];
  // An invited person can be among the heroes, and is not a member yet.
  if (room.joinedCount === null || room.invitedCount !== 0) return null;
  return room.joinedCount > 1 && room.heroes.length === room.joinedCount - 1
    ? [self, ...room.heroes]
    : null;
}

/** `session`, answering from the snapshot what it holds. Only for rooms the session has joined. */
function sessionOver(
  session: RoomSession,
  rooms: ReadonlyMap<string, SyncedRoom>,
  self: string,
): RoomSession {
  return {
    ...session,
    async roomType(roomId) {
      const room = rooms.get(roomId);
      if (!room) return session.roomType(roomId);
      const type = room.state.get('m.room.create')?.type;
      return typeof type === 'string' ? type.trim() || null : null;
    },
    async state(roomId, type, key = '') {
      const room = rooms.get(roomId);
      return room && key === '' && SYNC_STATE_TYPES.includes(type)
        ? room.state.get(type) ?? null
        : session.state(roomId, type, key);
    },
    async joinedMembers(roomId) {
      const room = rooms.get(roomId);
      const members = room && membersInSummary(room, self);
      return members
        ? members.map((userId) => ({ userId, displayName: null }))
        : session.joinedMembers(roomId);
    },
  };
}

/** One `/sync` for every room; empty when it fails, and each room is then read on its own. */
async function syncedRooms(
  session: RoomSession,
  joined: readonly string[],
  log: string,
): Promise<Map<string, SyncedRoom>> {
  let answer: Map<string, SyncedRoom>;
  try {
    answer = await session.syncRooms({
      stateTypes: SYNC_STATE_TYPES,
      messagesPerRoom: SYNC_MESSAGES_PER_ROOM,
      timeoutMs: MESSAGES_SYNC_TIMEOUT_MS,
    });
  } catch (error) {
    if (!(error instanceof MatrixRequestError)) throw error;
    console.error(log, { step: 'sync', ...readErrorFields(error) });
    return new Map();
  }
  // `joined_rooms` decides which rooms are the person's. A room without its create event was not
  // answered in full, so it is read on its own.
  const rooms = new Map<string, SyncedRoom>();
  for (const roomId of joined) {
    const room = answer.get(roomId);
    if (room?.state.has('m.room.create')) rooms.set(roomId, room);
  }
  if (rooms.size < joined.length) {
    console.warn(log, { step: 'sync', missing: joined.length - rooms.size });
  }
  return rooms;
}

function latestTs(room: SyncedRoom | undefined): number {
  const ts = (room?.messages[0] as { origin_server_ts?: unknown } | undefined)
    ?.origin_server_ts;
  return typeof ts === 'number' ? ts : 0;
}

/** Whether a kind is one the caller asked for. */
export function kindFilter(input: {
  kind?: MessagesInboxKind;
  context?: MessagesInboxContextFilter;
}): (kind: MessagesInboxKind) => boolean {
  return (kind) =>
    (input.kind === undefined || input.kind === kind) &&
    matchesInboxContext(kind, input.context);
}

/** Whether the caller narrowed the read at all. */
export function isFiltered(input: {
  kind?: MessagesInboxKind;
  context?: MessagesInboxContextFilter;
}): boolean {
  return (
    input.kind !== undefined ||
    (input.context !== undefined && input.context !== 'all')
  );
}

/** Kinds a room without a label can have: the others are listed only when labelled. */
const UNLABELLED_KINDS: readonly MessagesInboxKind[] = [
  'dm',
  'group',
  'space',
  'space-public',
  'pipeline',
  'ecosystem',
  'network',
];

/** The kinds the database leaves open for a room `/sync` did not answer. */
function possibleKinds(
  roomId: string,
  inbox: MessageInboxContext,
): readonly MessagesInboxKind[] {
  const labelled = classifyInboxRoom({
    roomId,
    roomType: null,
    aliases: [],
    inbox,
  });
  if (!labelled || labelled.kind === 'untyped') return UNLABELLED_KINDS;
  // `spaces.chat_room_id` can also name the space's public room or that of its ecosystem.
  if (labelled.kind === 'space') return ['space', 'space-public', 'ecosystem'];
  // A Compass section and the proposal that changes it share one room: the label of the proposal
  // comes first, and the room itself says which of the two it is.
  if (
    labelled.kind === 'proposal' &&
    inbox.contexts.some((row) => row.roomId.trim() === roomId.trim())
  ) {
    return ['proposal', 'context'];
  }
  return [labelled.kind];
}

export type InboxRooms = {
  inbox: MessageInboxContext;
  /** Rooms that can match, the most recently active first. */
  roomIds: string[];
  /** True when more rooms could match than one read covers. */
  capped: boolean;
  /** The session to classify rooms with: it answers from the snapshot where it can. */
  over: (session: RoomSession) => RoomSession;
  snapshot: InboxSnapshot;
  /** True when `/sync` answered. */
  synced: boolean;
};

/**
 * What the Messages reads need to know about the person's rooms before any room is read on its own:
 * one `/sync` for the state and latest messages of all of them, and the labels of the database.
 * Rooms that cannot match the filter are left out here.
 */
export async function readInboxRooms(
  ctx: ReadCtx,
  {
    session,
    self,
    joined,
    wanted,
    keepAll,
    log,
  }: {
    session: RoomSession;
    /** The Matrix account of the session. */
    self: string;
    joined: string[];
    wanted: (kind: MessagesInboxKind) => boolean;
    /** Read every room, for a later page: the first may have used one now past the cap. */
    keepAll: boolean;
    log: string;
  },
): Promise<InboxRooms> {
  const caller = ctx.actor;
  const labelsOf = (joinedRoomIds: string[]) =>
    caller.kind === 'user'
      ? getMessageInboxContext(ctx, {
          memberId: caller.person.id,
          walletAddress: caller.address,
          joinedRoomIds,
          strictMemberSpaces: true,
          // `joined` is what the person's own session just answered.
          roomSpaceAccess: roomSpaceAccessFor(ctx, { joinedRooms: joined }),
        })
      : Promise.resolve(EMPTY_INBOX);

  const sync = syncedRooms(session, joined, log);
  // Labels cover as many rooms as the cap, so a larger inbox waits to know which ones matter.
  const early =
    joined.length <= MESSAGES_ROOM_CAP
      ? Promise.all([sync, labelsOf(joined)])
      : null;
  const [rooms, earlyLabels] = early ? await early : [await sync, null];

  const over = (base: RoomSession) => sessionOver(base, rooms, self);
  const known = over(session);
  let roomIds = joined.filter((roomId) => {
    const type = rooms.get(roomId)?.state.get('m.room.create')?.type;
    if (typeof type !== 'string' || !type.trim()) return true;
    const kind = inboxKindForRoomType(type);
    return kind !== null && wanted(kind);
  });
  const latest = new Map(roomIds.map((id) => [id, latestTs(rooms.get(id))]));
  roomIds.sort((a, b) => latest.get(b)! - latest.get(a)!);
  const capped = roomIds.length > MESSAGES_ROOM_CAP;
  if (!keepAll) roomIds = roomIds.slice(0, MESSAGES_ROOM_CAP);
  const inbox = earlyLabels ?? (await labelsOf(roomIds));

  const untyped: string[] = [];
  const unlabelled = new Set<string>();
  const matching: string[] = [];
  for (const roomId of roomIds) {
    if (!rooms.has(roomId)) {
      const kinds = possibleKinds(roomId, inbox);
      if (!kinds.some(wanted)) continue;
      if (kinds === UNLABELLED_KINDS) unlabelled.add(roomId);
    } else if (
      wanted('group') &&
      (rooms.get(roomId)?.joinedCount ?? Infinity) > 2 &&
      classifyInboxRoom({
        roomId,
        roomType: await known.roomType(roomId),
        aliases: await roomAliases(known, roomId),
        inbox,
      })?.kind === 'untyped'
    ) {
      untyped.push(roomId);
    }
    matching.push(roomId);
  }
  // Without `/sync` nothing says how active a room is: direct chats, which have no label, go first.
  const ordered =
    rooms.size > 0
      ? matching
      : [
          ...matching.filter((roomId) => unlabelled.has(roomId)),
          ...matching.filter((roomId) => !unlabelled.has(roomId)),
        ];

  const looked = new Set(untyped);
  const bound =
    untyped.length > 0
      ? await findBoundRoomIds(ctx, { roomIds: untyped })
      : new Set<string>();

  return {
    inbox,
    roomIds: ordered,
    capped,
    over,
    snapshot: {
      recent: (roomId) => {
        const room = rooms.get(roomId);
        return room && { events: room.messages, complete: isComplete(room) };
      },
      joinedCount: (roomId) => rooms.get(roomId)?.joinedCount,
      isBound: (roomId) => (looked.has(roomId) ? bound.has(roomId) : undefined),
    },
    synced: rooms.size > 0,
  };
}
