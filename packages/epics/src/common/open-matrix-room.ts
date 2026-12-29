import { MatrixRoomMembersOnlyError } from '@hypha-platform/core/client';

/** Waits between tries; a room is opened at most one more time than this. */
export const ROOM_OPEN_RETRY_DELAYS_MS = [1000, 3000] as const;
/** The first sync of an account with many rooms can take tens of seconds. */
export const ROOM_SYNC_TIMEOUT_MS = 20_000;
const ROOM_SYNC_POLL_MS = 100;

const delay = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Wait until sync has put the room in the Matrix client. The client is usable before its first
 * sync, and a join resolves before the room arrives: reading the room then throws "Room not found".
 */
export async function waitForSyncedRoom(
  hasRoom: () => boolean,
  isCancelled: () => boolean = () => false,
): Promise<void> {
  const deadline = Date.now() + ROOM_SYNC_TIMEOUT_MS;
  while (!hasRoom()) {
    if (isCancelled()) return;
    if (Date.now() >= deadline) {
      throw new Error('Room not available in Matrix client after sync');
    }
    await delay(ROOM_SYNC_POLL_MS);
  }
}

/**
 * Try to open a room a few times before giving up: a homeserver or server action can fail once.
 * A refusal ("members only") is an answer, not a failure, and is not asked again.
 */
export async function openRoomWithRetry<T>(
  open: () => Promise<T>,
  {
    isCancelled,
    onRetry,
  }: { isCancelled: () => boolean; onRetry: (error: unknown) => void },
): Promise<T> {
  for (const retryDelay of ROOM_OPEN_RETRY_DELAYS_MS) {
    try {
      return await open();
    } catch (error) {
      if (error instanceof MatrixRoomMembersOnlyError || isCancelled()) {
        throw error;
      }
      onRetry(error);
      await delay(retryDelay);
      if (isCancelled()) throw error;
    }
  }
  return open();
}
