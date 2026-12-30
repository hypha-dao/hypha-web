import { EventType, type MatrixClient, type Room } from 'matrix-js-sdk';
import {
  contentMentionsMatrixUser,
  extractMentionUserIdsFromPlainBody,
  getMessageReplaceTargetEventId,
  isHyphaBotMatrixIdentity,
  isRedactedRoomMessageEvent,
  replacePlainTextMatrixMxidsWithLabels,
  stripMatrixReplyFallback,
} from '@hypha-platform/core/client';
import { unescapeMarkdownPunctuation } from '@hypha-platform/ui-utils';

import {
  effectiveReadCursorEventId,
  replacementEventsByRootId,
  wireContentForMentionParse,
} from '../../common/human-chat-panel/matrix-chat-unread';

/** A mention older than this is not "recent" and stays in Messages. */
export const HOME_MENTION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const HOME_MENTION_LIMIT = 30;
const HOME_MENTION_TEXT_MAX = 280;

/** A message that @-mentions the viewer and that they have not answered. */
export type HomeMentionEvent = {
  eventId: string;
  roomId: string;
  senderId: string;
  /** The message body as sent, without the quoted reply above it. */
  body: string;
  timestamp: number;
  /** False once the viewer's read marker has passed it. */
  unread: boolean;
};

function unreadFor(
  room: Room,
  viewerId: string,
  readUpToId: string | null,
  eventId: string,
): boolean {
  if (readUpToId) {
    const order = room.compareEventOrdering(readUpToId, eventId);
    if (order !== null && order >= 0) return false;
  }
  if (
    typeof room.hasUserReadEvent === 'function' &&
    room.hasUserReadEvent(viewerId, eventId)
  ) {
    return false;
  }
  return true;
}

/**
 * The text of the message. An edit carries the new text in `m.new_content`;
 * its own `body` is the fallback for old clients and starts with `* `.
 */
function mentionBody(wire: Record<string, unknown> | undefined): string {
  const edited = wire?.['m.new_content'];
  if (edited && typeof edited === 'object') {
    const body = (edited as Record<string, unknown>).body;
    if (typeof body === 'string') return body;
  }
  return typeof wire?.body === 'string' ? wire.body : '';
}

/**
 * Mentions of the viewer in one joined room that still wait for them: sent by
 * someone else (not the Hypha bot), recent, and with no message of the
 * viewer's own after them in the room. Only unread ones are listed, except the
 * ones in `keep`: a mention the viewer opened from Home stays until they
 * answer it, although opening the room marks it read.
 */
export function roomMentionsWaiting(
  room: Room,
  viewerId: string,
  options: { now: number; keep?: ReadonlySet<string> },
): HomeMentionEvent[] {
  const timeline = room.getLiveTimeline().getEvents();
  let ownLatestTs = 0;
  for (const event of timeline) {
    if (event.getType() !== EventType.RoomMessage) continue;
    if (event.getSender() !== viewerId) continue;
    if (isRedactedRoomMessageEvent(event)) continue;
    // Correcting an old message of their own is not an answer.
    if (getMessageReplaceTargetEventId(event) != null) continue;
    const ts = event.getTs() || 0;
    if (ts > ownLatestTs) ownLatestTs = ts;
  }
  const replacements = replacementEventsByRootId(timeline);
  const readUpToId = effectiveReadCursorEventId(room, viewerId);
  const out: HomeMentionEvent[] = [];
  for (const event of timeline) {
    if (event.getType() !== EventType.RoomMessage) continue;
    const eventId = event.getId();
    const senderId = event.getSender();
    if (!eventId || !senderId || senderId === viewerId) continue;
    if (isRedactedRoomMessageEvent(event)) continue;
    if (getMessageReplaceTargetEventId(event) != null) continue;
    if (isHyphaBotMatrixIdentity(senderId)) continue;
    const timestamp = event.getTs() || 0;
    if (timestamp <= 0 || options.now - timestamp > HOME_MENTION_MAX_AGE_MS) {
      continue;
    }
    // Writing in the room after the mention is the answer.
    if (timestamp <= ownLatestTs) continue;
    const wire = wireContentForMentionParse(event, replacements);
    if (!contentMentionsMatrixUser(wire, viewerId)) continue;
    const unread = unreadFor(room, viewerId, readUpToId, eventId);
    if (!unread && !options.keep?.has(eventId)) continue;
    const body = mentionBody(wire);
    out.push({
      eventId,
      roomId: room.roomId,
      senderId,
      body: stripMatrixReplyFallback(body),
      timestamp,
      unread,
    });
  }
  return out;
}

/** The newest waiting mentions across every room the viewer has joined. */
export function collectHomeMentions(
  client: Pick<MatrixClient, 'getRooms'>,
  viewerId: string,
  options: { now: number; keep?: ReadonlySet<string>; limit?: number },
): HomeMentionEvent[] {
  const limit = options.limit ?? HOME_MENTION_LIMIT;
  const found: HomeMentionEvent[] = [];
  for (const room of client.getRooms()) {
    try {
      if (room.getMyMembership() !== 'join') continue;
      found.push(...roomMentionsWaiting(room, viewerId, options));
    } catch {
      // One unreadable room must not hide the mentions of the others.
    }
  }
  return found
    .sort(
      (left, right) =>
        right.timestamp - left.timestamp ||
        left.eventId.localeCompare(right.eventId),
    )
    .slice(0, Math.max(0, limit));
}

/** An id as the editor leaves it in a body: `<@id>` wrappers and `\_` escapes undone. */
function plainMentionBody(body: string): string {
  return unescapeMarkdownPunctuation(body.replace(/<(@[^>\s]+)>/g, '$1'));
}

/** A bridged Hypha account written without its server, or one the scan below missed. */
const BRIDGED_ID_LEFT =
  /@?(?:dev|prev|prod)_privy_did_privy_[A-Za-z0-9]+(?::[^\s,;!?)\]]*)?/gi;

/** The Matrix ids a message names in its text, so each can be given a name. */
export function homeMentionUserIds(body: string): string[] {
  return extractMentionUserIdsFromPlainBody(plainMentionBody(body));
}

/**
 * The message as one line of plain text: Matrix ids become `@Name`, markdown
 * escapes left by the editor (`\~`, `\_`) are dropped, and it is cut to a
 * length a Home row can show. A member nobody can name becomes
 * `@<unknownLabel>`: a raw Matrix id is never shown.
 */
export function homeMentionText(
  body: string,
  labelFor: (matrixUserId: string) => string | null | undefined,
  unknownLabel: string,
): string {
  const unknown = `@${unknownLabel.replace(/^@/, '').trim()}`;
  // Unescape first: an id written as `@prod\_privy…` is not an id until then.
  const named = replacePlainTextMatrixMxidsWithLabels(
    plainMentionBody(body),
    (id) => {
      const label = labelFor(id)?.replace(/^@/, '').trim();
      return label ? `@${label}` : unknown;
    },
  ).replace(BRIDGED_ID_LEFT, unknown);
  const text = named
    .replace(/\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= HOME_MENTION_TEXT_MAX) return text;
  return `${text.slice(0, HOME_MENTION_TEXT_MAX - 1).trimEnd()}…`;
}
