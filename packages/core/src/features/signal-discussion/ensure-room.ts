import 'server-only';

import type { DataRequest } from '../../data-access/types';
import {
  MatrixRequestError,
  createBotRoom,
  finishBotRoom,
  joinPersonToRoom,
  type RoomSession,
} from '../../data-access/person-matrix';
import { linkSignalRoomIfNone } from '../../data-access/signal-discussions';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';

/** The room step gets at most this long before the caller carries on without it. */
export const ROOM_STEP_DEADLINE_MS = 8_000;

export type EnsuredRoom =
  | {
      kind: 'ready';
      roomId: string;
      /** The bot that created the room when this call created and linked it; else null. */
      bot: RoomSession | null;
      /** True when this call also added the `admin` account to the room it created. */
      joinedAdmin?: boolean;
    }
  | { kind: 'not_ready' };

/** Keeps the function alive until `work` settles after the response (the platform's hook). */
export type KeepAlive = (work: Promise<unknown>) => void;

const statusOf = (error: unknown) =>
  error instanceof MatrixRequestError ? error.status : null;

/**
 * Give a signal its discussion room when it has none (#2610 batch 4a). The bot creates a room
 * with nobody else in it, then one conditional write links it only if the signal still has none:
 * of two calls at once, exactly one links its room and the other uses that one, and the bot
 * leaves the room it made. Only a linked room gets its other
 * bots, rights and people; the rights may be set after the response (`keepAlive`).
 *
 * Never throws: a failure or the deadline is `not_ready`, and the caller carries on without a
 * discussion. Work still running at the deadline goes on; it may still link its room, which is
 * then simply the signal's room. A room whose link nobody confirmed is never left by the bot: it
 * may be the signal's.
 */
export async function ensureSignalRoom(
  request: DataRequest,
  {
    signal,
    spaceId,
    admin,
    joinAdmin = false,
    keepAlive,
    deadlineMs = ROOM_STEP_DEADLINE_MS,
  }: {
    signal: { id: number; title: string };
    spaceId: number;
    /**
     * Matrix account given full rights in a room this call creates (the signal's creator); null
     * when they have none. When a promise rejects, no room is created: a linked room stays, so a
     * later call must be able to give the rights (as in the app, #2837).
     */
    admin: string | null | Promise<string | null>;
    /** Also add that account to the room, as the app's create does (best effort). */
    joinAdmin?: boolean;
    keepAlive?: KeepAlive;
    deadlineMs?: number;
  },
): Promise<EnsuredRoom> {
  // The signal's room once it is known, whoever linked it: the answer at the deadline.
  const state: { linked: EnsuredRoom | null } = { linked: null };

  const link = async (roomId: string) => {
    const input = { signalId: signal.id, spaceId, roomId };
    try {
      return await linkSignalRoomIfNone(request, input);
    } catch {
      // The write may have landed before its answer was lost: the same link again tells.
      return linkSignalRoomIfNone(request, input);
    }
  };

  const work = async (): Promise<EnsuredRoom> => {
    const account = await admin;
    const created = await createBotRoom({
      title: signal.title,
      type: HYPHA_ROOM_TYPES.signal,
    });
    if (!created) return { kind: 'not_ready' };
    const { roomId, bot } = created;

    const result = await link(roomId);
    if (!result.linked && result.roomId !== roomId) {
      // Another call linked its room first, or the signal is gone: the room made
      // here is not used, and the bot (alone in it) leaves it.
      const winner: EnsuredRoom = result.roomId
        ? { kind: 'ready', roomId: result.roomId, bot: null }
        : { kind: 'not_ready' };
      // Known before the clean-up, so a slow leave never hides the discussion.
      if (winner.kind === 'ready') state.linked = winner;
      try {
        await bot.leave(roomId);
      } catch (error) {
        console.error('[features] unused discussion room not left', {
          status: statusOf(error),
        });
      }
      return winner;
    }
    const ready: Extract<EnsuredRoom, { kind: 'ready' }> = {
      kind: 'ready',
      roomId,
      bot,
      joinedAdmin: false,
    };
    state.linked = ready;

    if (joinAdmin && account) {
      let joined = false;
      let status: number | null = null;
      try {
        joined = await joinPersonToRoom({ roomId, matrixUserId: account, bot });
      } catch (error) {
        status = statusOf(error);
      }
      ready.joinedAdmin = joined;
      if (!joined) {
        console.error('[features] creator not added to the new room', {
          signalId: signal.id,
          status,
        });
      }
    }
    const finishing = finishBotRoom({ roomId, bot, admin: account });
    if (keepAlive) keepAlive(finishing);
    else await finishing;
    return ready;
  };

  const running = work().catch((error): EnsuredRoom => {
    // The name and status only: an error here may carry ids.
    console.error('[features] discussion room not created', {
      signalId: signal.id,
      error: error instanceof Error ? error.name : 'unknown',
      status: statusOf(error),
    });
    return state.linked ?? { kind: 'not_ready' };
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<EnsuredRoom>((resolve) => {
    timer = setTimeout(() => {
      // Linked already: the discussion exists, only its rights or the join are still running.
      resolve(state.linked ?? { kind: 'not_ready' });
      keepAlive?.(running);
    }, deadlineMs);
  });
  try {
    return await Promise.race([running, late]);
  } finally {
    clearTimeout(timer);
  }
}
