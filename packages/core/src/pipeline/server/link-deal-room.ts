import 'server-only';

import { and, eq, sql } from 'drizzle-orm';
import { deals } from '@hypha-platform/storage-postgres';

import type { DatabaseInstance } from '../../server';

/**
 * Link a discussion room to a pipeline item only when it has none. Two requests at once
 * leave exactly one room stored. A stored room is never replaced.
 */
export async function linkDealRoomIfNone(
  {
    dealId,
    spaceId,
    roomId,
  }: { dealId: number; spaceId: number; roomId: string },
  { db }: { db: DatabaseInstance },
): Promise<{ linked: boolean; roomId: string | null }> {
  const room = roomId.trim();
  if (!room) throw new Error('A room id is required to link a pipeline room');
  const deal = and(eq(deals.id, dealId), eq(deals.spaceId, spaceId));
  const [linked] = await db
    .update(deals)
    .set({ chatRoomId: room })
    .where(
      and(
        deal,
        sql`(${deals.chatRoomId} is null or ${deals.chatRoomId} !~ '[^[:space:]]')`,
      ),
    )
    .returning();
  if (linked) return { linked: true, roomId: room };
  const [current] = await db
    .select({ chatRoomId: deals.chatRoomId })
    .from(deals)
    .where(deal)
    .limit(1);
  return { linked: false, roomId: current?.chatRoomId?.trim() || null };
}
