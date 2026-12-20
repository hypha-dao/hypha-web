import { and, eq, or, sql } from 'drizzle-orm';
import {
  documents,
  spaceContextSections,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { storedChatRoomId } from '../discussion-room';

const emptyRoom = (
  column: typeof documents.chatRoomId | typeof spaceContextSections.chatRoomId,
) => sql`(${column} is null or ${column} !~ '[^[:space:]]')`;

async function linkIfNone({
  update,
  read,
}: {
  update: () => Promise<Array<{ chatRoomId: string | null }>>;
  read: () => Promise<Array<{ chatRoomId: string | null }>>;
}): Promise<string | null> {
  const [linked] = await update();
  const won = storedChatRoomId(linked?.chatRoomId);
  if (won) return won;
  const [current] = await read();
  return storedChatRoomId(current?.chatRoomId);
}

/** Link a discussion room to a governance document only if it has none. */
export async function linkCompassDocumentChatRoomIfNone(
  { documentId, roomId }: { documentId: number; roomId: string },
  { db }: DbConfig,
): Promise<string | null> {
  const room = storedChatRoomId(roomId);
  if (!room) return null;
  const document = eq(documents.id, documentId);
  return linkIfNone({
    update: () =>
      db
        .update(documents)
        .set({ chatRoomId: room })
        .where(and(document, emptyRoom(documents.chatRoomId)))
        .returning(),
    read: () =>
      db
        .select({ chatRoomId: documents.chatRoomId })
        .from(documents)
        .where(document)
        .limit(1),
  });
}

/** Link a discussion room to a Compass section only if it has none. */
export async function linkCompassSectionChatRoomIfNone(
  { sectionId, roomId }: { sectionId: number; roomId: string },
  { db }: DbConfig,
): Promise<string | null> {
  const room = storedChatRoomId(roomId);
  if (!room) return null;
  const section = eq(spaceContextSections.id, sectionId);
  return linkIfNone({
    update: () =>
      db
        .update(spaceContextSections)
        .set({ chatRoomId: room })
        .where(and(section, emptyRoom(spaceContextSections.chatRoomId)))
        .returning(),
    read: () =>
      db
        .select({ chatRoomId: spaceContextSections.chatRoomId })
        .from(spaceContextSections)
        .where(section)
        .limit(1),
  });
}

/**
 * Carry one discussion room between a Compass section and the document that
 * is its proposal or ratified agreement. Only when that document is exclusive
 * to this one section, so a multi-section proposal does not merge rooms.
 */
export async function unifyCompassDiscussionRoomsForDocument(
  { documentId }: { documentId: number },
  { db }: DbConfig,
): Promise<void> {
  const linked = or(
    eq(spaceContextSections.proposalDocumentId, documentId),
    eq(spaceContextSections.ratifiedDocumentId, documentId),
  );
  const sections = await db
    .select({
      id: spaceContextSections.id,
      chatRoomId: spaceContextSections.chatRoomId,
    })
    .from(spaceContextSections)
    .where(linked);
  const [document] = await db
    .select({ chatRoomId: documents.chatRoomId })
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1);
  if (!document) return;

  const uniqueSectionRooms = [
    ...new Set(
      sections
        .map((section) => storedChatRoomId(section.chatRoomId))
        .filter((id): id is string => id != null),
    ),
  ];
  const documentRoom = storedChatRoomId(document.chatRoomId);

  if (sections.length === 1) {
    const section = sections[0];
    if (!section) return;
    const canonical = storedChatRoomId(section.chatRoomId) || documentRoom;
    if (!canonical) return;
    if (!storedChatRoomId(section.chatRoomId)) {
      await linkCompassSectionChatRoomIfNone(
        { sectionId: section.id, roomId: canonical },
        { db },
      );
    }
    if (!documentRoom) {
      await linkCompassDocumentChatRoomIfNone(
        { documentId, roomId: canonical },
        { db },
      );
    }
    return;
  }

  if (uniqueSectionRooms.length === 1 && !documentRoom) {
    const room = uniqueSectionRooms[0];
    if (!room) return;
    await linkCompassDocumentChatRoomIfNone(
      { documentId, roomId: room },
      { db },
    );
  }
}
