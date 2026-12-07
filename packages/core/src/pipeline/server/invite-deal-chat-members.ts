import 'server-only';

import { ensureMemberJoinedRoomAction } from '../../matrix/server/actions';
import { resolvePersonMatrixUserId } from '../../matrix/server/person-matrix-user-id';
import type { DatabaseInstance } from '../../server';

/**
 * Puts the owner, account manager, and teammates into the item's room so a
 * message reaches them in Messages. A missing Matrix account is skipped.
 * A failed invite does not fail the room.
 */
export async function inviteDealChatMembers(
  { roomId, personIds }: { roomId: string; personIds: readonly number[] },
  { db }: { db: DatabaseInstance },
): Promise<void> {
  const room = roomId.trim();
  if (!room) return;
  const ids = [
    ...new Set(personIds.filter((id) => Number.isInteger(id) && id > 0)),
  ];
  await Promise.all(
    ids.map(async (personId) => {
      try {
        const matrixUserId = await resolvePersonMatrixUserId(
          { personId },
          { db },
        );
        if (!matrixUserId) return;
        await ensureMemberJoinedRoomAction({ roomId: room, matrixUserId });
      } catch (error) {
        console.warn('[pipeline-room] member was not added', {
          personId,
          error: error instanceof Error ? error.name : 'unknown',
        });
      }
    }),
  );
}
