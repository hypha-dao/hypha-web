/** In-flight claim written while a quest room is created. Not a Matrix room id. */
export const QUEST_ROOM_CLAIM_PREFIX = 'provisioning:';

/** Panel slug for a draft discussion (`openCoherenceChat` / quest channel). */
export const QUEST_DRAFT_CHAT_SLUG_PREFIX = 'draft:';

/** A stored Matrix room id, or null for empty / in-flight provisioning claims. */
export function storedQuestChatRoomId(
  value: string | null | undefined,
): string | null {
  const room = value?.trim() ?? '';
  if (!room || room.startsWith(QUEST_ROOM_CLAIM_PREFIX)) return null;
  return room;
}

export function questDraftChatSlug(draftId: number): string {
  return `${QUEST_DRAFT_CHAT_SLUG_PREFIX}${draftId}`;
}

export function parseQuestDraftChatSlug(slug: string): number | null {
  const raw = slug.trim();
  if (!raw.startsWith(QUEST_DRAFT_CHAT_SLUG_PREFIX)) return null;
  const idPart = raw.slice(QUEST_DRAFT_CHAT_SLUG_PREFIX.length);
  if (!/^[1-9]\d*$/.test(idPart)) return null;
  const id = Number(idPart);
  return Number.isSafeInteger(id) ? id : null;
}
