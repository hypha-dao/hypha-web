/** In-flight claim written while a quest room is created. Not a Matrix room id. */
export const QUEST_ROOM_CLAIM_PREFIX = 'provisioning:';

/** How long a `provisioning:` claim may block a replacement room. */
export const QUEST_ROOM_CLAIM_TTL_MS = 60_000;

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

export function isQuestRoomClaim(value: string | null | undefined): boolean {
  return Boolean(value?.trim().startsWith(QUEST_ROOM_CLAIM_PREFIX));
}

export function isExpiredQuestRoomClaim(
  value: string | null | undefined,
): boolean {
  const raw = value?.trim() ?? '';
  if (!raw.startsWith(QUEST_ROOM_CLAIM_PREFIX)) return false;
  const ts = Number(raw.slice(QUEST_ROOM_CLAIM_PREFIX.length).split(':')[0]);
  if (!Number.isFinite(ts)) return true;
  return Date.now() - ts > QUEST_ROOM_CLAIM_TTL_MS;
}

export function isLiveQuestRoomClaim(
  value: string | null | undefined,
): boolean {
  return isQuestRoomClaim(value) && !isExpiredQuestRoomClaim(value);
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
