import 'server-only';

import { and, eq } from 'drizzle-orm';
import { deals } from '@hypha-platform/storage-postgres';

import { createBotOwnedRoomAction } from '../../matrix/server/actions';
import { resolvePersonMatrixUserId } from '../../matrix/server/person-matrix-user-id';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import type { DatabaseInstance } from '../../server';
import { linkDealRoomIfNone } from './link-deal-room';
import { inviteDealChatMembers } from './invite-deal-chat-members';
import { findDealById } from './queries';

export type EnsureDealRoomResult =
  | { ok: true; roomId: string; created: boolean }
  | {
      ok: false;
      reason:
        | 'not_found'
        | 'admin_lookup_failed'
        | 'create_failed'
        | 'link_failed';
    };

/**
 * The discussion room of one pipeline item. Returns the stored room when there is one.
 * Otherwise the bot creates a pipeline room and it is linked only if the item still has none.
 */
export async function ensureDealRoom(
  {
    dealId,
    spaceId,
    resolveAdmin,
  }: {
    dealId: number;
    spaceId: number;
    resolveAdmin?: (deal: {
      ownerId: number;
    }) => Promise<string | null | undefined>;
  },
  { db }: { db: DatabaseInstance },
): Promise<EnsureDealRoomResult> {
  const [deal] = await db
    .select({
      id: deals.id,
      spaceId: deals.spaceId,
      ownerId: deals.ownerId,
      title: deals.title,
      chatRoomId: deals.chatRoomId,
    })
    .from(deals)
    .where(and(eq(deals.id, dealId), eq(deals.spaceId, spaceId)))
    .limit(1);
  if (!deal) return { ok: false, reason: 'not_found' };

  const stored = deal.chatRoomId?.trim();
  if (stored) return { ok: true, roomId: stored, created: false };

  let admin: string | undefined;
  try {
    const account = await resolveAdmin?.({ ownerId: deal.ownerId });
    admin = account?.trim() || undefined;
  } catch (error) {
    console.warn('[pipeline-room] admin account lookup failed', {
      dealId: deal.id,
      error: error instanceof Error ? error.name : 'unknown',
    });
    return { ok: false, reason: 'admin_lookup_failed' };
  }

  const created = await createBotOwnedRoomAction({
    title: deal.title?.trim() || 'Pipeline',
    grantPl100ToMatrixUserId: admin,
    roomType: HYPHA_ROOM_TYPES.pipeline,
  });
  if (!created) {
    console.warn('[pipeline-room] room not created', { dealId: deal.id });
    return { ok: false, reason: 'create_failed' };
  }

  let link: Awaited<ReturnType<typeof linkDealRoomIfNone>>;
  try {
    link = await linkDealRoomIfNone(
      { dealId: deal.id, spaceId: deal.spaceId, roomId: created.roomId },
      { db },
    );
  } catch (error) {
    console.warn('[pipeline-room] link not confirmed', {
      dealId: deal.id,
      createdRoomId: created.roomId,
      error: error instanceof Error ? error.name : 'unknown',
    });
    return { ok: false, reason: 'link_failed' };
  }
  if (link.linked) return { ok: true, roomId: created.roomId, created: true };
  if (!link.roomId) {
    console.warn('[pipeline-room] room not linked: deal gone', {
      dealId: deal.id,
      unusedRoomId: created.roomId,
    });
    return { ok: false, reason: 'link_failed' };
  }
  console.warn('[pipeline-room] link lost; using the stored room', {
    dealId: deal.id,
    storedRoomId: link.roomId,
    unusedRoomId: created.roomId,
  });
  return { ok: true, roomId: link.roomId, created: false };
}

/**
 * Opens the item's room for a member of its space, and adds the owner,
 * account manager, and teammates so a message shows up in their Messages.
 */
export async function openDealDiscussionRoom(
  { dealId, spaceId }: { dealId: number; spaceId: number },
  { db }: { db: DatabaseInstance },
): Promise<EnsureDealRoomResult> {
  const room = await ensureDealRoom(
    {
      dealId,
      spaceId,
      resolveAdmin: ({ ownerId }) =>
        resolvePersonMatrixUserId({ personId: ownerId }, { db }),
    },
    { db },
  );
  if (!room.ok) return room;
  const deal = await findDealById({ id: dealId, spaceId }, { db });
  if (deal) {
    await inviteDealChatMembers(
      {
        roomId: room.roomId,
        personIds: [
          deal.ownerId,
          deal.accountManagerId ?? 0,
          ...deal.teamMemberIds,
        ],
      },
      { db },
    );
  }
  return room;
}
