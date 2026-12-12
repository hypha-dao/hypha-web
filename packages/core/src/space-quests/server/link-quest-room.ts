import 'server-only';

import { and, eq, sql } from 'drizzle-orm';
import {
  documents,
  spaceQuestDrafts,
  spaceQuests,
} from '@hypha-platform/storage-postgres';

import type { DatabaseInstance } from '../../server';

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
