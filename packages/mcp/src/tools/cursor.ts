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
