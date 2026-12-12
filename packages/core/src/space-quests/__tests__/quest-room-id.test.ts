import { describe, expect, it } from 'vitest';
import {
  QUEST_DRAFT_CHAT_SLUG_PREFIX,
  QUEST_ROOM_CLAIM_PREFIX,
  QUEST_ROOM_CLAIM_TTL_MS,
  isExpiredQuestRoomClaim,
  isLiveQuestRoomClaim,
  parseQuestDraftChatSlug,
  questDraftChatSlug,
  storedQuestChatRoomId,
} from '../quest-room-id';

describe('storedQuestChatRoomId', () => {
  it('returns a Matrix room id', () => {
    expect(storedQuestChatRoomId('!quest:example.org')).toBe(
      '!quest:example.org',
    );
  });

  it('treats empty, whitespace, and in-flight claims as missing', () => {
    expect(storedQuestChatRoomId(null)).toBeNull();
    expect(storedQuestChatRoomId(undefined)).toBeNull();
    expect(storedQuestChatRoomId('')).toBeNull();
    expect(storedQuestChatRoomId('   ')).toBeNull();
    expect(
      storedQuestChatRoomId(`${QUEST_ROOM_CLAIM_PREFIX}123:abc`),
    ).toBeNull();
  });
});

describe('quest room claims', () => {
  it('treats a fresh provisioning token as live and an old one as expired', () => {
    const fresh = `${QUEST_ROOM_CLAIM_PREFIX}${Date.now()}:abc`;
    const expired = `${QUEST_ROOM_CLAIM_PREFIX}${
      Date.now() - QUEST_ROOM_CLAIM_TTL_MS - 1
    }:abc`;
    expect(isLiveQuestRoomClaim(fresh)).toBe(true);
    expect(isExpiredQuestRoomClaim(fresh)).toBe(false);
    expect(isLiveQuestRoomClaim(expired)).toBe(false);
    expect(isExpiredQuestRoomClaim(expired)).toBe(true);
  });
});

describe('quest draft chat slug', () => {
  it('round-trips a draft id for the panel channel', () => {
    expect(questDraftChatSlug(42)).toBe(`${QUEST_DRAFT_CHAT_SLUG_PREFIX}42`);
    expect(parseQuestDraftChatSlug('draft:42')).toBe(42);
  });

  it('rejects values that are not a draft slug', () => {
    expect(parseQuestDraftChatSlug('onboarding')).toBeNull();
    expect(parseQuestDraftChatSlug('draft:')).toBeNull();
    expect(parseQuestDraftChatSlug('draft:0')).toBeNull();
    expect(parseQuestDraftChatSlug('draft:01')).toBeNull();
    expect(parseQuestDraftChatSlug('draft:-3')).toBeNull();
    expect(parseQuestDraftChatSlug('draft:4.2')).toBeNull();
  });
});
