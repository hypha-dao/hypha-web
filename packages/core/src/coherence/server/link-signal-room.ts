import 'server-only';

import { and, eq, sql } from 'drizzle-orm';
import { coherences } from '@hypha-platform/storage-postgres';

import type { DatabaseInstance } from '../../server';

/**
 * Link a discussion room to a signal only if it has none (#2837): one conditional update, so of
 * two requests at once exactly one links its room and the other is told which room won. A stored
 * room is never replaced. Null and blank (only whitespace) count as none. Archived signals may
 * get a room, as in the app. `updated_at` is left alone: a room is not an edit of the signal.
 *
 * Returns whether this call linked `roomId`, and the room the signal has now (null when the
 * signal is not found).
 */
export async function linkSignalRoomIfNone(
  {
    signalId,
    spaceId,
    roomId,
  }: { signalId: number; spaceId: number; roomId: string },
  { db }: { db: DatabaseInstance },
): Promise<{ linked: boolean; roomId: string | null }> {
  const room = roomId.trim();
  if (!room) throw new Error('A room id is required to link a signal room');
  const signal = and(
    eq(coherences.id, signalId),
    eq(coherences.spaceId, spaceId),
  );
  const [linked] = await db
    .update(coherences)
    .set({ roomId: room })
    .where(
      and(
        signal,
        sql`(${coherences.roomId} is null or ${coherences.roomId} !~ '[^[:space:]]')`,
      ),
    )
    .returning();
  if (linked) return { linked: true, roomId: room };
  const [current] = await db
    .select({ roomId: coherences.roomId })
    .from(coherences)
    .where(signal)
    .limit(1);
  return { linked: false, roomId: current?.roomId?.trim() || null };
}
