import { isHiddenHumanChatMessageContent } from '../../matrix/human-chat-timeline-message';
import {
  extractMentionUserIdsFromPlainBody,
  replacePlainTextMatrixMxidsWithLabels,
} from '../../matrix/mentions';
import {
  HYPHA_MEDIA_BUNDLE_FIELD,
  stripMatrixReplyFallback,
} from '../../matrix/rich-reply';

/**
 * Room events turned into discussion messages, with no Matrix access: edits applied, deleted and
 * hidden messages left out (the same ones the app's chat hides), the quoted reply block removed.
 */
export type AttachmentCounts = {
  image: number;
  video: number;
  audio: number;
  file: number;
};

export type DiscussionMessage = {
  id: string;
  /** Matrix account of the author: for lookups only, never returned to a client. */
  sender: string;
  sentAt: Date;
  edited: boolean;
  replyTo: string | null;
  /** As written; may still name Matrix accounts (see `withoutMatrixIds`). */
  body: string;
  attachments: AttachmentCounts;
};

type Content = Record<string, unknown>;

type RoomMessage = {
  id: string;
  sender: string;
  ts: number;
  redacted: boolean;
  content: Content;
  relates: Content | null;
};

const record = (value: unknown): Content | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Content)
    : null;
const str = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

/** One `m.room.message` event; null for anything else. */
export function readRoomMessage(value: unknown): RoomMessage | null {
  const event = record(value);
  if (!event || event.type !== 'm.room.message') return null;
  const id = str(event.event_id);
  const sender = str(event.sender);
  if (!id || !sender) return null;
  const content = record(event.content) ?? {};
  return {
    id,
    sender,
    ts: typeof event.origin_server_ts === 'number' ? event.origin_server_ts : 0,
    // A deleted message keeps its event but loses its content.
    redacted:
      Boolean(record(event.unsigned)?.redacted_because) ||
      typeof content.msgtype !== 'string',
    content,
    relates: record(content['m.relates_to']),
  };
}

const editTarget = (m: RoomMessage): string | null =>
  m.relates?.rel_type === 'm.replace' ? str(m.relates.event_id) || null : null;

const replyTarget = (m: RoomMessage): string | null =>
  str(record(m.relates?.['m.in_reply_to'])?.event_id) || null;

const ATTACHMENT_KINDS = new Map<string, keyof AttachmentCounts>([
  ['m.image', 'image'],
  ['m.video', 'video'],
  ['m.audio', 'audio'],
  ['m.file', 'file'],
]);
const attachmentKind = (msgtype: unknown) => ATTACHMENT_KINDS.get(str(msgtype));

function attachmentsOf(content: Content): AttachmentCounts {
  const counts: AttachmentCounts = { image: 0, video: 0, audio: 0, file: 0 };
  const kind = attachmentKind(content.msgtype);
  if (!kind) return counts;
  counts[kind] += 1;
  const bundle = content[HYPHA_MEDIA_BUNDLE_FIELD];
  if (Array.isArray(bundle)) {
    for (const item of bundle) {
      counts[attachmentKind(record(item)?.msgtype) ?? 'file'] += 1;
    }
  }
  return counts;
}

/**
 * The quote Matrix clients put before a reply names the quoted account on its first line. A quote
 * the author wrote does not, and is kept.
 */
const REPLY_QUOTE = /^>\s?(?:\*\s)?<@[^>\s]+>/;

/** The written text: an attachment's file name is not text, its caption is. */
function textOf(content: Content, isReply: boolean): string {
  const body = typeof content.body === 'string' ? content.body : '';
  if (attachmentKind(content.msgtype)) {
    const filename = str(content.filename);
    if (!filename || filename === body.trim()) return '';
  }
  return (
    isReply && REPLY_QUOTE.test(body) ? stripMatrixReplyFallback(body) : body
  ).trim();
}

/** A message a person could see and reply to: not deleted, not an edit, not hidden by the app. */
export function isVisibleMessage(m: RoomMessage): boolean {
  return (
    !m.redacted &&
    m.relates?.rel_type !== 'm.replace' &&
    !isHiddenHumanChatMessageContent(m.content)
  );
}

/**
 * `events` as the homeserver returned them, newest first. The result is ordered by the time the
 * messages were sent, newest first, and `order` lists every message id in it (deleted ones included), so a cursor still finds its place
 * after its message was deleted.
 */
export function projectDiscussion(events: readonly unknown[]): {
  messages: DiscussionMessage[];
  order: string[];
} {
  const all: RoomMessage[] = [];
  const seen = new Set<string>();
  for (const event of events) {
    const m = readRoomMessage(event);
    if (!m || seen.has(m.id)) continue;
    seen.add(m.id);
    all.push(m);
  }
  // By the time they were sent: what "chronological" means is up to each homeserver. At the same
  // time, the homeserver's order stays (the sort is stable).
  all.sort((a, b) => b.ts - a.ts);

  const edits = new Map<string, RoomMessage[]>();
  for (const m of all) {
    const target = editTarget(m);
    if (!target || m.redacted) continue;
    const list = edits.get(target);
    if (list) list.push(m);
    else edits.set(target, [m]);
  }

  const messages: DiscussionMessage[] = [];
  for (const m of all) {
    if (!isVisibleMessage(m)) continue;
    // Only the author's own edit counts.
    let edit: RoomMessage | null = null;
    for (const e of edits.get(m.id) ?? []) {
      if (e.sender !== m.sender || !record(e.content['m.new_content']))
        continue;
      // The newest wins; at the same time, the larger event id (as Matrix decides).
      if (
        edit === null ||
        e.ts > edit.ts ||
        (e.ts === edit.ts && e.id > edit.id)
      ) {
        edit = e;
      }
    }
    const content =
      (edit && record(edit.content['m.new_content'])) ?? m.content;
    const replyTo = replyTarget(m);
    messages.push({
      id: m.id,
      sender: m.sender,
      sentAt: new Date(m.ts),
      edited: edit !== null,
      replyTo,
      body: textOf(content, replyTo !== null),
      attachments: attachmentsOf(content),
    });
  }
  return { messages, order: all.map((m) => m.id) };
}

/** Matrix accounts named in a text, to look their names up. */
export const mentionedAccounts = (body: string): string[] =>
  extractMentionUserIdsFromPlainBody(body);

/** What stands in for a mentioned account whose name is not known. */
export const UNKNOWN_MENTION = '@member';

const ANY_MATRIX_ID = /(?<![\w.])@[^\s:@]+:[A-Za-z0-9.\-[\]]+(?::\d+)?/g;
const BRIDGED_ACCOUNT =
  /@?\b(?:dev|prev|prod)_privy_[a-z0-9_]+(?::[a-z0-9.-]+)?/gi;
const ACCOUNT_ID = /\bdid:privy:[a-z0-9]+/gi;

/** The text with every Matrix account replaced by the member's name, or by `@member`. */
export function withoutMatrixIds(
  body: string,
  nameOf: (matrixUserId: string) => string | null,
): string {
  return replacePlainTextMatrixMxidsWithLabels(body, (id) => {
    const name = nameOf(id)?.trim();
    // A name never brings an id back in.
    return name && !name.includes(':') ? `@${name}` : UNKNOWN_MENTION;
  })
    .replace(ANY_MATRIX_ID, UNKNOWN_MENTION)
    .replace(BRIDGED_ACCOUNT, UNKNOWN_MENTION)
    .replace(ACCOUNT_ID, UNKNOWN_MENTION);
}
