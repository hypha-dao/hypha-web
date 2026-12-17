import 'server-only';

import { and, eq, sql } from 'drizzle-orm';
import {
  documents,
  spaceQuestDrafts,
  spaceQuests,
} from '@hypha-platform/storage-postgres';

import type { DatabaseInstance } from '../../common/server/types';
import { isExpiredQuestRoomClaim } from '../quest-room-id';
import { isEmptyLeftoverDiscussionRoom } from './empty-leftover-discussion-room';

async function linkIfNone<T extends { chatRoomId: string | null }>({
  update,
  read,
  roomId,
}: {
  update: () => Promise<T[]>;
  read: () => Promise<Array<{ chatRoomId: string | null }>>;
  roomId: string;
}): Promise<{ linked: boolean; roomId: string | null }> {
  const room = roomId.trim();
  if (!room) throw new Error('A room id is required to link a quest room');
  const [linked] = await update();
  if (linked) return { linked: true, roomId: room };
  const [current] = await read();
  return { linked: false, roomId: current?.chatRoomId?.trim() || null };
}

/**
 * Link a discussion room to a quest only if it has none. A stored room is
 * never replaced, including in-flight provisioning claims.
 */
export async function linkQuestRoomIfNone(
  {
    questId,
    spaceId,
    roomId,
  }: { questId: number; spaceId: number; roomId: string },
  { db }: { db: DatabaseInstance },
): Promise<{ linked: boolean; roomId: string | null }> {
  const room = roomId.trim();
  if (!room) throw new Error('A room id is required to link a quest room');
  const quest = and(
    eq(spaceQuests.id, questId),
    eq(spaceQuests.spaceId, spaceId),
  );
  return linkIfNone({
    roomId: room,
    update: () =>
      db
        .update(spaceQuests)
        .set({ chatRoomId: room })
        .where(
          and(
            quest,
            sql`(${spaceQuests.chatRoomId} is null or ${spaceQuests.chatRoomId} !~ '[^[:space:]]')`,
          ),
        )
        .returning(),
    read: () =>
      db
        .select({ chatRoomId: spaceQuests.chatRoomId })
        .from(spaceQuests)
        .where(quest)
        .limit(1),
  });
}

/** Link a discussion room to a quest draft only if it has none. */
export async function linkQuestDraftRoomIfNone(
  {
    draftId,
    spaceId,
    roomId,
  }: { draftId: number; spaceId: number; roomId: string },
  { db }: { db: DatabaseInstance },
): Promise<{ linked: boolean; roomId: string | null }> {
  const room = roomId.trim();
  if (!room)
    throw new Error('A room id is required to link a quest draft room');
  const draft = and(
    eq(spaceQuestDrafts.id, draftId),
    eq(spaceQuestDrafts.spaceId, spaceId),
  );
  return linkIfNone({
    roomId: room,
    update: () =>
      db
        .update(spaceQuestDrafts)
        .set({ chatRoomId: room })
        .where(
          and(
            draft,
            sql`(${spaceQuestDrafts.chatRoomId} is null or ${spaceQuestDrafts.chatRoomId} !~ '[^[:space:]]')`,
          ),
        )
        .returning(),
    read: () =>
      db
        .select({ chatRoomId: spaceQuestDrafts.chatRoomId })
        .from(spaceQuestDrafts)
        .where(draft)
        .limit(1),
  });
}

/**
 * Write this discussion room onto a quest, replacing an empty leftover id.
 * A stored room with messages is left untouched.
 */
export async function replaceQuestChatRoom(
  {
    questId,
    spaceId,
    roomId,
  }: { questId: number; spaceId: number; roomId: string },
  { db }: { db: DatabaseInstance },
): Promise<{ roomId: string | null }> {
  const room = roomId.trim();
  if (!room) throw new Error('A room id is required to link a quest room');
  const quest = and(
    eq(spaceQuests.id, questId),
    eq(spaceQuests.spaceId, spaceId),
  );
  const [current] = await db
    .select({ chatRoomId: spaceQuests.chatRoomId })
    .from(spaceQuests)
    .where(quest)
    .limit(1);
  const checkedRoomId = current?.chatRoomId?.trim() || null;
  if (checkedRoomId === room) return { roomId: room };
  if (checkedRoomId && !(await isEmptyLeftoverDiscussionRoom(checkedRoomId))) {
    return { roomId: checkedRoomId };
  }
  if (!checkedRoomId) {
    const linked = await linkIfNone({
      roomId: room,
      update: () =>
        db
          .update(spaceQuests)
          .set({ chatRoomId: room })
          .where(
            and(
              quest,
              sql`(${spaceQuests.chatRoomId} is null or ${spaceQuests.chatRoomId} !~ '[^[:space:]]')`,
            ),
          )
          .returning(),
      read: () =>
        db
          .select({ chatRoomId: spaceQuests.chatRoomId })
          .from(spaceQuests)
          .where(quest)
          .limit(1),
    });
    return { roomId: linked.roomId };
  }
  const replaced = await replaceExactChatRoomId({
    expected: checkedRoomId,
    roomId: room,
    update: () =>
      db
        .update(spaceQuests)
        .set({ chatRoomId: room })
        .where(and(quest, eq(spaceQuests.chatRoomId, checkedRoomId)))
        .returning(),
    read: () =>
      db
        .select({ chatRoomId: spaceQuests.chatRoomId })
        .from(spaceQuests)
        .where(quest)
        .limit(1),
  });
  return { roomId: replaced.roomId };
}

/**
 * Write this discussion room onto a document, replacing an empty leftover id.
 * A stored room with messages is left untouched.
 */
export async function replaceDocumentChatRoom(
  { documentId, roomId }: { documentId: number; roomId: string },
  { db }: { db: DatabaseInstance },
): Promise<{ roomId: string | null }> {
  const room = roomId.trim();
  if (!room) throw new Error('A room id is required to link a document room');
  const document = eq(documents.id, documentId);
  const [current] = await db
    .select({ chatRoomId: documents.chatRoomId })
    .from(documents)
    .where(document)
    .limit(1);
  const checkedRoomId = current?.chatRoomId?.trim() || null;
  if (checkedRoomId === room) return { roomId: room };
  if (checkedRoomId && !(await isEmptyLeftoverDiscussionRoom(checkedRoomId))) {
    return { roomId: checkedRoomId };
  }
  if (!checkedRoomId) {
    const linked = await linkIfNone({
      roomId: room,
      update: () =>
        db
          .update(documents)
          .set({ chatRoomId: room })
          .where(
            and(
              document,
              sql`(${documents.chatRoomId} is null or ${documents.chatRoomId} !~ '[^[:space:]]')`,
            ),
          )
          .returning(),
      read: () =>
        db
          .select({ chatRoomId: documents.chatRoomId })
          .from(documents)
          .where(document)
          .limit(1),
    });
    return { roomId: linked.roomId };
  }
  const replaced = await replaceExactChatRoomId({
    expected: checkedRoomId,
    roomId: room,
    update: () =>
      db
        .update(documents)
        .set({ chatRoomId: room })
        .where(and(document, eq(documents.chatRoomId, checkedRoomId)))
        .returning(),
    read: () =>
      db
        .select({ chatRoomId: documents.chatRoomId })
        .from(documents)
        .where(document)
        .limit(1),
  });
  return { roomId: replaced.roomId };
}

/** Link a discussion room to a governance document only if it has none. */
export async function linkDocumentChatRoomIfNone(
  { documentId, roomId }: { documentId: number; roomId: string },
  { db }: { db: DatabaseInstance },
): Promise<{ linked: boolean; roomId: string | null }> {
  const room = roomId.trim();
  if (!room) throw new Error('A room id is required to link a document room');
  const document = eq(documents.id, documentId);
  return linkIfNone({
    roomId: room,
    update: () =>
      db
        .update(documents)
        .set({ chatRoomId: room })
        .where(
          and(
            document,
            sql`(${documents.chatRoomId} is null or ${documents.chatRoomId} !~ '[^[:space:]]')`,
          ),
        )
        .returning(),
    read: () =>
      db
        .select({ chatRoomId: documents.chatRoomId })
        .from(documents)
        .where(document)
        .limit(1),
  });
}

async function replaceExactChatRoomId<T extends { chatRoomId: string | null }>({
  expected,
  roomId,
  update,
  read,
}: {
  expected: string;
  roomId: string;
  update: () => Promise<T[]>;
  read: () => Promise<Array<{ chatRoomId: string | null }>>;
}): Promise<{ linked: boolean; roomId: string | null }> {
  const room = roomId.trim();
  const claim = expected.trim();
  if (!room) throw new Error('A room id is required to link a quest room');
  if (!claim) return { linked: false, roomId: null };
  const [updated] = await update();
  if (updated) return { linked: true, roomId: room };
  const [current] = await read();
  return { linked: false, roomId: current?.chatRoomId?.trim() || null };
}

/**
 * Ownership-checked replacement of an expired `provisioning:` claim with a
 * Matrix room. A live claim or an already-stored room is left untouched.
 */
export async function replaceExpiredQuestRoomClaim(
  {
    questId,
    spaceId,
    expiredClaim,
    roomId,
  }: {
    questId: number;
    spaceId: number;
    expiredClaim: string;
    roomId: string;
  },
  { db }: { db: DatabaseInstance },
): Promise<{ linked: boolean; roomId: string | null }> {
  const claim = expiredClaim.trim();
  if (!isExpiredQuestRoomClaim(claim)) {
    const [current] = await db
      .select({ chatRoomId: spaceQuests.chatRoomId })
      .from(spaceQuests)
      .where(and(eq(spaceQuests.id, questId), eq(spaceQuests.spaceId, spaceId)))
      .limit(1);
    return { linked: false, roomId: current?.chatRoomId?.trim() || null };
  }
  const quest = and(
    eq(spaceQuests.id, questId),
    eq(spaceQuests.spaceId, spaceId),
  );
  const room = roomId.trim();
  return replaceExactChatRoomId({
    expected: claim,
    roomId: room,
    update: () =>
      db
        .update(spaceQuests)
        .set({ chatRoomId: room })
        .where(and(quest, eq(spaceQuests.chatRoomId, claim)))
        .returning(),
    read: () =>
      db
        .select({ chatRoomId: spaceQuests.chatRoomId })
        .from(spaceQuests)
        .where(quest)
        .limit(1),
  });
}

/** Ownership-checked replacement of an expired draft `provisioning:` claim. */
export async function replaceExpiredQuestDraftRoomClaim(
  {
    draftId,
    spaceId,
    expiredClaim,
    roomId,
  }: {
    draftId: number;
    spaceId: number;
    expiredClaim: string;
    roomId: string;
  },
  { db }: { db: DatabaseInstance },
): Promise<{ linked: boolean; roomId: string | null }> {
  const claim = expiredClaim.trim();
  if (!isExpiredQuestRoomClaim(claim)) {
    const [current] = await db
      .select({ chatRoomId: spaceQuestDrafts.chatRoomId })
      .from(spaceQuestDrafts)
      .where(
        and(
          eq(spaceQuestDrafts.id, draftId),
          eq(spaceQuestDrafts.spaceId, spaceId),
        ),
      )
      .limit(1);
    return { linked: false, roomId: current?.chatRoomId?.trim() || null };
  }
  const draft = and(
    eq(spaceQuestDrafts.id, draftId),
    eq(spaceQuestDrafts.spaceId, spaceId),
  );
  const room = roomId.trim();
  return replaceExactChatRoomId({
    expected: claim,
    roomId: room,
    update: () =>
      db
        .update(spaceQuestDrafts)
        .set({ chatRoomId: room })
        .where(and(draft, eq(spaceQuestDrafts.chatRoomId, claim)))
        .returning(),
    read: () =>
      db
        .select({ chatRoomId: spaceQuestDrafts.chatRoomId })
        .from(spaceQuestDrafts)
        .where(draft)
        .limit(1),
  });
}
