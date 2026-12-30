import 'server-only';

import {
  MatrixRequestError,
  type RoomSession,
} from '../../data-access/person-matrix';
import { findRoomBindings } from '../../data-access/signal-discussions';
import type { MessageInboxContext } from '../../data-access/message-inbox';
import type { DataRequest } from '../../data-access/types';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import { contentMentionsMatrixUser } from '../../matrix/mentions';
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
/** Rooms read at once: low, because the homeserver limits the rate per account. */
export const MESSAGES_CONCURRENCY = 4;
/** Walk `/messages` this many pages when the first page is membership noise. */
const HISTORY_PEEK_PAGES = 8;
const HISTORY_PEEK_LIMIT = 10;
const SIGNAL_TEAM_BODY_MARKER = '[hypha:signal-team]';
const SIGNAL_TEAM_MSGTYPE = 'io.hypha.signal.team.v1';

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
   * rooms, matching the Messages list. Named `chatId` reads skip this so a room the
   * person can still open is readable even when the list hides it.
   */
  matchListVisibility: boolean;
  /** The person's Matrix ids, for signal team and mention checks. */
  selfIds: readonly string[];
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

function eventTs(value: unknown): number | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const ts = (value as { origin_server_ts?: unknown }).origin_server_ts;
  return typeof ts === 'number' && Number.isFinite(ts) && ts > 0 ? ts : null;
}

function eventContent(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const content = (value as { content?: unknown }).content;
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    return null;
  }
  return content as Record<string, unknown>;
}

function isRedactedEvent(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const unsigned = (value as { unsigned?: unknown }).unsigned;
  if (!unsigned || typeof unsigned !== 'object' || Array.isArray(unsigned)) {
    return false;
  }
  return Boolean((unsigned as { redacted_because?: unknown }).redacted_because);
}

function isSignalTeamNotice(content: Record<string, unknown>): boolean {
  const msgtype =
    typeof content.msgtype === 'string' ? content.msgtype.trim() : '';
  const body = typeof content.body === 'string' ? content.body.trim() : '';
  return (
    msgtype === SIGNAL_TEAM_MSGTYPE || body.startsWith(SIGNAL_TEAM_BODY_MARKER)
  );
}

function teamIncludesSelf(
  content: Record<string, unknown>,
  selfIds: ReadonlySet<string>,
): boolean {
  const owner =
    typeof content.ownerMatrixUserId === 'string'
      ? content.ownerMatrixUserId.trim()
      : '';
  if (owner && selfIds.has(owner)) return true;
  const members = Array.isArray(content.memberMatrixUserIds)
    ? content.memberMatrixUserIds
    : [];
  return members.some((id) => typeof id === 'string' && selfIds.has(id.trim()));
}

/**
 * Newest `m.room.message` timestamp. The homeserver filter still walks
 * membership events, so the first page can be empty while `end` remains.
 * `unknown` means we hit the page cap with more history left: do not treat
 * that as an empty room.
 */
async function lastMessageTs(
  session: RoomSession,
  roomId: string,
): Promise<number | null | 'unknown'> {
  const tokens = new Set<string>();
  let from: string | undefined;
  for (let page = 0; page < HISTORY_PEEK_PAGES; page += 1) {
    const batch = await session.messages(roomId, {
      limit: HISTORY_PEEK_LIMIT,
      ...(from !== undefined ? { from } : {}),
    });
    for (const event of batch.chunk) {
      const ts = eventTs(event);
      if (ts != null) return ts;
    }
    if (!batch.end) return null;
    if (tokens.has(batch.end)) return null;
    tokens.add(batch.end);
    from = batch.end;
  }
  return 'unknown';
}

async function signalMembershipHint(
  session: RoomSession,
  roomId: string,
  selfIds: readonly string[],
): Promise<{ onSignalTeam: boolean; mentioned: boolean }> {
  const mine = new Set(selfIds.filter((id) => id.trim().length > 0));
  if (mine.size === 0) return { onSignalTeam: false, mentioned: false };
  const tokens = new Set<string>();
  let from: string | undefined;
  let team: { ts: number; onTeam: boolean } | null = null;
  let mentioned = false;
  for (let page = 0; page < HISTORY_PEEK_PAGES; page += 1) {
    const batch = await session.messages(roomId, {
      limit: HISTORY_PEEK_LIMIT,
      ...(from !== undefined ? { from } : {}),
    });
    for (const event of batch.chunk) {
      if (isRedactedEvent(event)) continue;
      const content = eventContent(event);
      if (!content) continue;
      if (isSignalTeamNotice(content)) {
        const ts = eventTs(event) ?? 0;
        if (!team || ts >= team.ts) {
          team = { ts, onTeam: teamIncludesSelf(content, mine) };
        }
      }
      if (!mentioned) {
        mentioned = [...mine].some((id) =>
          contentMentionsMatrixUser(content, id),
        );
      }
    }
    if (!batch.end) break;
    if (tokens.has(batch.end)) break;
    tokens.add(batch.end);
    from = batch.end;
  }
  return { onSignalTeam: Boolean(team?.onTeam), mentioned };
}

function signalAssignee(inbox: MessageInboxContext, roomId: string): boolean {
  const id = roomId.trim();
  if (!id) return false;
  return inbox.signals.some(
    (signal) => signal.notified && signal.roomId.trim() === id,
  );
}

/**
 * Classify one joined room as a Messages chat. Null when it is not in the
 * Messages inbox, or when it cannot be seen. Never joins.
 */
export async function inspectJoinedChat(
  session: RoomSession,
  roomId: string,
  {
    includeArchived,
    request,
    inbox,
    now,
    matchListVisibility,
    selfIds,
  }: InspectOptions,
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

    if (kind === 'signal' && !signalAssignee(inbox, roomId)) {
      const hint = await signalMembershipHint(session, roomId, selfIds);
      if (!hint.onSignalTeam && !hint.mentioned) return null;
    }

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
          lastTs !== 'unknown' &&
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
