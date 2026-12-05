/** How long a room the server just linked may take to reach this client's store. */
export const SIGNAL_ROOM_READY_TIMEOUT_MS = 10_000;
const READY_POLL_MS = 50;

/**
 * Open a signal's discussion room from the browser (#2837): ask the server for the signal's room
 * (the stored one, or one linked now only if there is still none), join it, and wait a while for
 * this client to have it (a slow sync is not a failed open; a call checks for the room itself).
 * The browser never picks the room: when another request linked its room first,
 * the server returns that one and this continues there, without asking or warning the user.
 *
 * Throws when the server gives no room or the join fails; the caller shows its usual message and
 * never falls back to a room the signal does not point at.
 */
export async function openSignalRoom({
  slug,
  ensure,
  join,
  hasRoom,
  readyTimeoutMs = SIGNAL_ROOM_READY_TIMEOUT_MS,
  sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
}: {
  slug: string;
  ensure: (slug: string) => Promise<{ roomId: string }>;
  join: (roomId: string) => Promise<string>;
  /** Whether the client's store has the room yet; omitted: no wait after the join. */
  hasRoom?: (roomId: string) => boolean;
  readyTimeoutMs?: number;
  sleep?: (ms: number) => Promise<unknown>;
}): Promise<string> {
  const signalSlug = slug.trim();
  if (!signalSlug) throw new Error('A signal slug is required');
  const { roomId } = await ensure(signalSlug);
  const stored = roomId?.trim();
  if (!stored) throw new Error('The server returned no signal room');
  const joined = (await join(stored))?.trim() || stored;
  if (hasRoom) {
    for (
      let waited = 0;
      !hasRoom(joined) && waited < readyTimeoutMs;
      waited += READY_POLL_MS
    ) {
      await sleep(READY_POLL_MS);
    }
  }
  return joined;
}

/**
 * Open a thread whose signal had no room here (#2837). Returns null, and changes nothing, when the
 * viewer has opened something else meanwhile; throws when no room could be opened.
 */
export async function openSignalThreadRoom({
  open,
  isCurrent,
  onOpened,
}: {
  open: () => Promise<string>;
  isCurrent: () => boolean;
  onOpened: (roomId: string) => void;
}): Promise<string | null> {
  const roomId = await open();
  if (!isCurrent()) return null;
  onOpened(roomId);
  return roomId;
}
