/**
 * The cursor is the offset of the next unseen item, so it keeps its meaning when `pageSize`
 * changes between calls (a page number would repeat or skip items).
 */
export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset })).toString('base64url');
}

/**
 * A discussion cursor names the last message seen, so messages that arrive meanwhile do not shift
 * the pages. `undefined`: no cursor; `null`: not a valid one.
 */
export function encodeMessageCursor(messageId: string): string {
  return Buffer.from(JSON.stringify({ m: messageId })).toString('base64url');
}

export function decodeMessageCursor(
  cursor: string | undefined,
): string | undefined | null {
  if (cursor === undefined) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, 'base64url').toString('utf8'),
    );
    return typeof parsed?.m === 'string' &&
      parsed.m.length > 0 &&
      parsed.m.length <= 255
      ? parsed.m
      : null;
  } catch {
    return null;
  }
}

export function decodeCursor(cursor: string | undefined): number | null {
  if (cursor === undefined) return 0;
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, 'base64url').toString('utf8'),
    );
    return Number.isInteger(parsed?.o) && parsed.o >= 0 && parsed.o <= 1_000_000
      ? parsed.o
      : null;
  } catch {
    return null;
  }
}

const ROOM_ID = /^![^\s]{1,254}$/;

/** Opaque id of a Messages chat. The room id never appears as a tool field. */
export function encodeChatId(roomId: string): string {
  return Buffer.from(JSON.stringify({ r: roomId })).toString('base64url');
}

/**
 * `undefined`: no chat; `null`: not a valid one.
 */
export function decodeChatId(
  chatId: string | undefined,
): string | undefined | null {
  if (chatId === undefined) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(chatId, 'base64url').toString('utf8'),
    );
    return typeof parsed?.r === 'string' && ROOM_ID.test(parsed.r)
      ? parsed.r
      : null;
  } catch {
    return null;
  }
}

export type ChatMessagesCursor = {
  sentAtMs: number;
  messageId: string;
  chatId: string;
  sinceMs: number;
  untilMs: number;
  perRoom: number;
};

/**
 * Encoded chatId for a 255-character room id after worst-case JSON escaping
 * (control characters become `\u0001`). Quote/backslash ids are shorter (~690).
 */
export const CHAT_ID_MAX = 2044;
/**
 * Encoded cursor for worst-case JSON escaping of a max-length room id and
 * message id, plus window bounds and the per-room budget.
 */
export const CHAT_MESSAGES_CURSOR_MAX = 5000;

export function encodeChatMessagesCursor(cursor: ChatMessagesCursor): string {
  return Buffer.from(
    JSON.stringify({
      t: cursor.sentAtMs,
      m: cursor.messageId,
      c: cursor.chatId,
      s: cursor.sinceMs,
      u: cursor.untilMs,
      p: cursor.perRoom,
    }),
  ).toString('base64url');
}

/**
 * `undefined`: no cursor; `null`: not a valid one.
 */
export function decodeChatMessagesCursor(
  cursor: string | undefined,
): ChatMessagesCursor | undefined | null {
  if (cursor === undefined) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, 'base64url').toString('utf8'),
    );
    if (!Number.isInteger(parsed?.t) || parsed.t < 0) return null;
    if (
      typeof parsed?.m !== 'string' ||
      parsed.m.length < 1 ||
      parsed.m.length > 255
    ) {
      return null;
    }
    if (typeof parsed?.c !== 'string' || parsed.c.length < 1) return null;
    if (parsed.c.length > CHAT_ID_MAX) return null;
    if (!decodeChatId(parsed.c)) return null;
    if (!Number.isInteger(parsed?.s) || parsed.s < 0) return null;
    if (!Number.isInteger(parsed?.u) || parsed.u < 0) return null;
    if (!Number.isInteger(parsed?.p) || parsed.p < 1) return null;
    return {
      sentAtMs: parsed.t,
      messageId: parsed.m,
      chatId: parsed.c,
      sinceMs: parsed.s,
      untilMs: parsed.u,
      perRoom: parsed.p,
    };
  } catch {
    return null;
  }
}
