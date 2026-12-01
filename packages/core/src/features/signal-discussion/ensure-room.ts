import 'server-only';

import type { DataRequest } from '../../data-access/types';
import {
  MatrixRequestError,
  createBotSignalRoom,
  joinPersonToRoom,
  type RoomSession,
} from '../../data-access/person-matrix';
import { linkSignalRoomIfNone } from '../../data-access/signal-discussions';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';

/** The whole room step (create, link, rights) gets at most this long. */
export const ROOM_STEP_DEADLINE_MS = 8_000;

export type EnsuredRoom =
  | {
      kind: 'ready';
      roomId: string;
      /** True when this call created and linked the room. */
      created: boolean;
      /** The bot that created the room, when this call created it. */
      bot: RoomSession | null;
    }
  | { kind: 'not_ready' };

class RoomStepTimeout extends Error {}

/**
 * Give a signal its discussion room when it has none (#2610 batch 4a). The bot creates a room,
 * then one conditional write links it only if the signal still has none: of two calls at once,
 * exactly one links its room and the other uses that one, and the bot leaves the room it made.
 * An archived signal gets no room. Never throws: a failure or the deadline is `not_ready`, and the
 * caller carries on without a discussion. Work still running at the deadline is not cancelled;
 * it may still link its room, which is then simply the signal's room.
 */
export async function ensureSignalRoom(
  request: DataRequest,
  {
    signal,
    spaceId,
    admin,
    joinAfterCreate = null,
    deadlineMs = ROOM_STEP_DEADLINE_MS,
  }: {
    signal: { id: number; title: string };
    spaceId: number;
    /** Matrix account given full rights in a room this call creates (the signal's creator). */
    admin: string | null;
    /**
     * Matrix account added to a room this call creates, before the deadline (the creator, as the
     * app's create does). Best effort: a failed join leaves the room ready, and the person joins
     * on their first comment.
     */
    joinAfterCreate?: string | null;
    deadlineMs?: number;
  },
): Promise<EnsuredRoom> {
  const work = async (): Promise<EnsuredRoom> => {
    const created = await createBotSignalRoom({
      title: signal.title,
      type: HYPHA_ROOM_TYPES.signal,
      admin,
    });
    if (!created) return { kind: 'not_ready' };
    const link = await linkSignalRoomIfNone(request, {
      signalId: signal.id,
      spaceId,
      roomId: created.roomId,
    });
    if (link.linked) {
      if (joinAfterCreate) {
        try {
          await joinPersonToRoom({
            roomId: created.roomId,
            matrixUserId: joinAfterCreate,
            bot: created.bot,
          });
        } catch (error) {
          console.error('[features] creator not added to the new room', {
            status: error instanceof MatrixRequestError ? error.status : null,
          });
        }
      }
      return {
        kind: 'ready',
        roomId: created.roomId,
        created: true,
        bot: created.bot,
      };
    }
    // Another call linked its room first, or the signal was archived meanwhile: the room made
    // here is not used. The bot leaves it (best effort), so nobody is left in it.
    try {
      await created.bot.leave(created.roomId);
    } catch (error) {
      console.error('[features] unused discussion room not left', {
        status: error instanceof MatrixRequestError ? error.status : null,
      });
    }
    return link.roomId
      ? { kind: 'ready', roomId: link.roomId, created: false, bot: null }
      : { kind: 'not_ready' };
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new RoomStepTimeout()), deadlineMs);
      }),
    ]);
  } catch (error) {
    // The name and status only: an error here may carry ids.
    console.error('[features] discussion room not created', {
      signalId: signal.id,
      error: error instanceof Error ? error.name : 'unknown',
      status: error instanceof MatrixRequestError ? error.status : null,
    });
    return { kind: 'not_ready' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
