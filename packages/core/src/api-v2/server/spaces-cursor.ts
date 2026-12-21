import { createHash } from 'node:crypto';
import type { SpacePosition } from '../../features/space-order';

/** Where the next page of the space list starts. */
export type SpacesCursor = {
  /** The slug of the sharing channel to go on in; `null` = the app's own channel. */
  channel: string | null;
  /** The last space already given in that channel; `null` = start at its first. */
  after: SpacePosition | null;
};

/**
 * What a cursor belongs to: the filters of the call that made it. With other filters it would point
 * into another list. The page size and the blocks may change between pages.
 */
export function filtersKey(filters: Record<string, unknown>): string {
  const sorted = Object.entries(filters)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return createHash('sha256')
    .update(JSON.stringify(sorted))
    .digest('base64url')
    .slice(0, 12);
}

/**
 * Opaque to the app. It says where to go on and allows nothing: every page checks the shares and the
 * access rules again.
 */
export function encodeSpacesCursor(cursor: SpacesCursor, key: string): string {
  return Buffer.from(
    JSON.stringify([
      key,
      cursor.channel,
      cursor.after && [cursor.after.title, cursor.after.slug],
    ]),
  ).toString('base64url');
}

/** `null` = not a cursor of this list. */
export function decodeSpacesCursor(
  cursor: string,
  key: string,
): SpacesCursor | null {
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(cursor, 'base64url').toString('utf8'),
    );
    if (!Array.isArray(parsed) || parsed.length !== 3) return null;
    const [madeFor, channel, after] = parsed as unknown[];
    if (madeFor !== key) return null;
    if (channel !== null && typeof channel !== 'string') return null;
    if (after === null) return { channel, after: null };
    if (!Array.isArray(after) || after.length !== 2) return null;
    const [title, slug] = after as unknown[];
    if (typeof title !== 'string' || typeof slug !== 'string') return null;
    return { channel, after: { title, slug } };
  } catch {
    return null;
  }
}
