import 'server-only';

import type { DataRequest } from '../../data-access/types';
import {
  MatrixRequestError,
  createBotRoom,
  finishBotRoom,
  type RoomSession,
} from '../../data-access/person-matrix';
import { setSpaceContextSectionChatRoom } from '../../data-access/space-context';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import type { SpaceContextSectionKey } from '../../space-context/constants';
import type { KeepAlive } from '../signal-discussion/ensure-room';
import {
  ROOM_STEP_DEADLINE_MS,
  type EnsuredRoom,
} from '../signal-discussion/ensure-room';

export type { EnsuredRoom, KeepAlive };

const statusOf = (error: unknown) =>
  error instanceof MatrixRequestError ? error.status : null;

/**
 * Give a Compass section its discussion room when it has none. The bot creates a room with
 * nobody else in it, then one conditional write links it only if the section still has none:
 * of two calls at once, exactly one links its room and the other uses that one, and the bot
 * leaves the room it made. Never throws: a failure or the deadline is `not_ready`.
 */
export async function ensureContextSectionRoom(
  request: DataRequest,
  {
    spaceSlug,
    sectionKey,
    title,
    admin,
    keepAlive,
    deadlineMs = ROOM_STEP_DEADLINE_MS,
  }: {
    spaceSlug: string;
    sectionKey: SpaceContextSectionKey;
    title: string;
    admin: string | null | Promise<string | null>;
    keepAlive?: KeepAlive;
    deadlineMs?: number;
  },
): Promise<EnsuredRoom> {
  const state: { linked: EnsuredRoom | null } = { linked: null };

  const link = async (roomId: string) => {
    const input = { spaceSlug, sectionKey, chatRoomId: roomId };
    try {
      return await setSpaceContextSectionChatRoom(request, input);
    } catch {
      return setSpaceContextSectionChatRoom(request, input);
    }
  };

  const work = async (): Promise<EnsuredRoom> => {
    const account = await admin;
    const created = await createBotRoom({
      title,
      type: HYPHA_ROOM_TYPES.context,
    });
    if (!created) return { kind: 'not_ready' };
    const { roomId, bot } = created;

    const kept = await link(roomId);
    if (!kept || kept !== roomId) {
      const winner: EnsuredRoom = kept
        ? { kind: 'ready', roomId: kept, bot: null }
        : { kind: 'not_ready' };
      if (winner.kind === 'ready') state.linked = winner;
      try {
        await bot.leave(roomId);
      } catch (error) {
        console.error('[features] unused Compass discussion room not left', {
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

    const finishing = finishBotRoom({ roomId, bot, admin: account });
    if (keepAlive) keepAlive(finishing);
    else await finishing;
    return ready;
  };

  const running = work().catch((error): EnsuredRoom => {
    console.error('[features] Compass discussion room not created', {
      error: error instanceof Error ? error.name : 'unknown',
      status: statusOf(error),
    });
    return state.linked ?? { kind: 'not_ready' };
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<EnsuredRoom>((resolve) => {
    timer = setTimeout(() => {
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
