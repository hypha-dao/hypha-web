import 'server-only';

import { eq } from 'drizzle-orm';
import { coherences } from '@hypha-platform/storage-postgres';

import { createBotOwnedRoomAction } from '../../matrix/server/actions';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import type { DatabaseInstance } from '../../server';
import { linkSignalRoomIfNone } from './link-signal-room';

export type EnsureSignalRoomResult =
  | {
      ok: true;
      /** The signal's room: the stored one, or the one this call created and linked. */
      roomId: string;
      /** True when this call created and linked the room. */
      created: boolean;
    }
  | {
      ok: false;
      reason:
        | 'not_found'
        | 'admin_lookup_failed'
        | 'create_failed'
        | 'link_failed';
    };

/**
 * The discussion room of one signal (#2837). Returns the stored room when there is one. Otherwise
 * Hypha's bot creates a signal room and it is linked only if the signal still has none: when
 * another request linked its room first, that room is returned, and the room made here stays
 * unused (it is logged; nobody but the bots is in it). A stored room is never replaced.
 *
 * `resolveAdmin` names the Matrix account given full rights in a room this call creates; it is
 * only called when a room is created. When it throws, no room is created: the room is linked for
 * good, so a retry must be able to give the rights. The caller has checked who may reach the signal.
 */
export async function ensureSignalRoom(
  {
    slug,
    resolveAdmin,
  }: {
    slug: string;
    resolveAdmin?: (signal: {
      creatorId: number | null;
    }) => Promise<string | null | undefined>;
  },
  { db }: { db: DatabaseInstance },
): Promise<EnsureSignalRoomResult> {
  const [signal] = await db
    .select({
      id: coherences.id,
      spaceId: coherences.spaceId,
      creatorId: coherences.creatorId,
      title: coherences.title,
      roomId: coherences.roomId,
    })
    .from(coherences)
    .where(eq(coherences.slug, slug.trim()))
    .limit(1);
  if (!signal || signal.spaceId == null)
    return { ok: false, reason: 'not_found' };

  const stored = signal.roomId?.trim();
  if (stored) return { ok: true, roomId: stored, created: false };

  let admin: string | undefined;
  try {
    const account = await resolveAdmin?.({ creatorId: signal.creatorId });
    admin = account?.trim() || undefined;
  } catch (error) {
    console.warn('[signal-room] admin account lookup failed', {
      signalId: signal.id,
      error: error instanceof Error ? error.name : 'unknown',
    });
    return { ok: false, reason: 'admin_lookup_failed' };
  }
  const created = await createBotOwnedRoomAction({
    title: signal.title?.trim() || 'Conversation',
    grantPl100ToMatrixUserId: admin,
    roomType: HYPHA_ROOM_TYPES.signal,
  });
  if (!created) {
    console.warn('[signal-room] room not created', { signalId: signal.id });
    return { ok: false, reason: 'create_failed' };
  }

  let link: Awaited<ReturnType<typeof linkSignalRoomIfNone>>;
  try {
    link = await linkSignalRoomIfNone(
      { signalId: signal.id, spaceId: signal.spaceId, roomId: created.roomId },
      { db },
    );
  } catch (error) {
    // The write may have landed before its answer was lost: the next request reads what is stored.
    console.warn('[signal-room] link not confirmed', {
      signalId: signal.id,
      createdRoomId: created.roomId,
      error: error instanceof Error ? error.name : 'unknown',
    });
    return { ok: false, reason: 'link_failed' };
  }
  if (link.linked) return { ok: true, roomId: created.roomId, created: true };
  if (!link.roomId) {
    console.warn('[signal-room] room not linked: signal gone', {
      signalId: signal.id,
      unusedRoomId: created.roomId,
    });
    return { ok: false, reason: 'link_failed' };
  }
  // Another request linked its room first: everyone continues in that one.
  console.warn('[signal-room] link lost; using the stored room', {
    signalId: signal.id,
    storedRoomId: link.roomId,
    unusedRoomId: created.roomId,
  });
  return { ok: true, roomId: link.roomId, created: false };
}
