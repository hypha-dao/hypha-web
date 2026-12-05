import type { CallFeed } from 'matrix-js-sdk/lib/webrtc/callFeed';

/** LiveKit identity (`matrixUserId:tabId`) of the participant behind a feed; falls back to the user id. */
export function feedIdentity(
  feed: Pick<CallFeed, 'userId'> & { identity?: string },
): string {
  return feed.identity?.trim() || feed.userId?.trim() || '';
}

/**
 * Key of one feed: identity + purpose. Must not contain anything that changes without the
 * participant changing (a list index, reaction versions, the active speaker, the LiveKit sid that
 * a full reconnect replaces): a key change remounts the `<video>` and flashes the tile (#2708).
 * Camera tiles are keyed by their stable slot instead (`call-tile-slots.ts`).
 */
export function feedKey(
  feed: Pick<CallFeed, 'userId' | 'purpose'> & { identity?: string },
): string {
  return `${feedIdentity(feed)}:${String(feed.purpose)}`;
}
