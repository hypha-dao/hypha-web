import { sanitizeMentionIds } from '../../actions/notify-chat-mention.utils';
import type { MatrixEvent, ParsedMessageEvent } from './types';

const MATRIX_TO_PILL = /matrix\.to\/#\/((?:@|%40)[^"'?/#\s]+)/g;

const MXID_RE = /^@[^:\s]+:[^:\s]+$/;

/** A Matrix id as written in a message body, with an optional port on the server name. */
const MXID_WITH_PORT_RE = /^@[^:\s]+:[^:\s]+(?::\d+)?$/;

const MXID_IN_TEXT = /@[a-z0-9._=\-/+]+:[a-z0-9.-]+(?::\d+)?/gi;

/** A character that can continue a Matrix id written in text. */
const ID_CHAR = /[a-z0-9._=\-/+:]/i;

/** A body is scanned up to this many characters; a longer text is not a chat message to read. */
const MAX_SCANNED_CHARS = 8_000;

/** The classic reply fallback opens with `> <@author:server> `. */
const REPLY_FALLBACK_FIRST_LINE = /^> <@[^>\s]+>/;

/**
 * The text the sender wrote: a reply's quoted fallback (`> <@author> text` lines, then a blank
 * line) removed, so the quoted author and anyone the quoted text named are not counted again.
 * An ordinary `>` quote that is not a reply fallback is left as written.
 */
export function stripReplyFallback(body: string): string {
  const lines = body.split(/\r?\n/);
  if (!REPLY_FALLBACK_FIRST_LINE.test(lines[0] ?? '')) return body;
  let i = 0;
  while (i < lines.length && lines[i]!.startsWith('>')) i += 1;
  if (i < lines.length && lines[i]!.trim() === '') i += 1;
  return lines.slice(i).join('\n');
}

/** Drops trailing dots and dashes (sentence punctuation, not part of a server name). Linear. */
function trimTrailingPunctuation(id: string): string {
  let end = id.length;
  while (end > 0 && (id[end - 1] === '.' || id[end - 1] === '-')) end -= 1;
  return id.slice(0, end);
}

/**
 * Matrix ids written as plain text in a message body (#2864): the create toggle and the composer
 * write them so. The reply fallback is skipped, each id is kept exactly as written (identifiers
 * are case-sensitive) and must have the shape of an id, with or without a port. Used for the
 * attention maps only; notifications keep `m.mentions` and pills.
 */
export function matrixIdsInText(text: string): string[] {
  if (!text) return [];
  const found: string[] = [];
  const scanned = stripReplyFallback(text.slice(0, MAX_SCANNED_CHARS));
  // A match that runs up to the cut, with the text going on after it, may be a piece of a longer
  // id (`@bob:host` of `@bob:host:8448`), which is another identity: it is not read.
  const nextChar =
    text.length > MAX_SCANNED_CHARS ? text.charAt(MAX_SCANNED_CHARS) : '';
  const cutContinuesId = nextChar !== '' && ID_CHAR.test(nextChar);
  for (const match of scanned.matchAll(MXID_IN_TEXT)) {
    // The id pattern leaves out a final `:` (a port separator), so a match may end one character
    // short of the cut.
    const rest = scanned.slice(match.index + match[0].length);
    if (cutContinuesId && (rest === '' || rest === ':')) continue;
    found.push(trimTrailingPunctuation(match[0]));
  }
  return sanitizeMentionIds(found).filter((id) => MXID_WITH_PORT_RE.test(id));
}

/** Pull mentioned MXIDs from `m.mentions` (MSC3952) first, else matrix.to pills in the HTML body. */
function extractMentions(event: MatrixEvent): string[] {
  const explicit = event.content?.['m.mentions']?.user_ids;
  if (Array.isArray(explicit) && explicit.length > 0) {
    return sanitizeMentionIds(explicit).filter((id) => MXID_RE.test(id));
  }

  const formatted = event.content?.formatted_body;
  if (typeof formatted !== 'string' || formatted.length === 0) return [];

  const found: string[] = [];
  for (const match of formatted.matchAll(MATRIX_TO_PILL)) {
    const raw = match[1];
    if (!raw) continue;
    try {
      const decoded = decodeURIComponent(raw);
      if (MXID_RE.test(decoded)) found.push(decoded);
    } catch {
      // malformed escape — skip
    }
  }
  return sanitizeMentionIds(found);
}

/**
 * Normalise a raw Matrix event, or return `null` when it isn't a member-authored chat message the
 * receiver should act on:
 *  - not `m.room.message`  (state events, membership, reactions, redactions, …)
 *  - missing `event_id` / `room_id` / `sender`
 *  - `m.notice`            (bot/automation echoes)
 *  - an edit (`m.relates_to.rel_type === 'm.replace'`) — a new `event_id` per edit means
 *    `claimProcessedEvent`'s dedupe-by-`event_id` doesn't catch these; every edit would otherwise
 *    re-notify the whole room.
 *  - redacted — covers a message redacted before the reconciler's scan sees it (`/messages`
 *    still returns it as `m.room.message`, but redaction strips `content` down to nothing, so
 *    `msgtype` itself is gone; a legitimate media message with no text `body` still has its
 *    `msgtype`, so this doesn't drop those).
 *
 * Bot-sender suppression is applied later (`receiveTransaction`), where the bot MXID list lives.
 */
export function parseMessageEvent(
  event: MatrixEvent,
): ParsedMessageEvent | null {
  if (event.type !== 'm.room.message') return null;

  const matrixEventId = event.event_id?.trim();
  const roomId = event.room_id?.trim();
  const senderMxid = event.sender?.trim();
  if (!matrixEventId || !roomId || !senderMxid) return null;

  const msgtype = event.content?.msgtype;
  if (!msgtype) return null;
  if (msgtype === 'm.notice') return null;

  const relatesTo = event.content?.['m.relates_to'] as
    | { rel_type?: string }
    | undefined;
  if (relatesTo?.rel_type === 'm.replace') return null;

  const body =
    typeof event.content?.body === 'string' ? event.content.body : '';

  const occurredAt =
    typeof event.origin_server_ts === 'number' && event.origin_server_ts > 0
      ? event.origin_server_ts
      : Date.now();

  return {
    matrixEventId,
    roomId,
    senderMxid,
    body,
    mentionedMatrixUserIds: extractMentions(event),
    occurredAt,
  };
}

/** A reaction (`m.reaction`) by a person, for the attention maps (#2864); otherwise `null`. */
export function parseReactionEvent(event: MatrixEvent): {
  eventId: string;
  roomId: string;
  senderMxid: string;
  occurredAt: number;
} | null {
  if (event.type !== 'm.reaction') return null;
  // The route does not check field types: a non-string value is skipped, never thrown on.
  const text = (value: unknown) =>
    typeof value === 'string' ? value.trim() : '';
  const eventId = text(event.event_id);
  const roomId = text(event.room_id);
  const senderMxid = text(event.sender);
  if (!eventId || !roomId || !senderMxid) return null;
  const relatesTo = event.content?.['m.relates_to'] as
    | { rel_type?: string }
    | undefined;
  if (relatesTo?.rel_type !== 'm.annotation') return null;
  const occurredAt =
    typeof event.origin_server_ts === 'number' && event.origin_server_ts > 0
      ? event.origin_server_ts
      : Date.now();
  return { eventId, roomId, senderMxid, occurredAt };
}
