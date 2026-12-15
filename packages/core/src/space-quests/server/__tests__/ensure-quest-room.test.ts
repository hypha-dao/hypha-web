import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../../matrix/server/actions', () => ({
  createBotOwnedRoomAction: vi.fn(),
  ensureMemberJoinedRoomAction: vi.fn(),
}));
vi.mock('../../../matrix/server/matrix-http-client', () => ({
  getMatrixBotAsToken: vi.fn(() => null),
  getMatrixHomeserverUrl: vi.fn(() => null),
  matrixSendStateEvent: vi.fn(),
}));
vi.mock('../link-quest-room', () => ({
  linkDocumentChatRoomIfNone: vi.fn(),
  linkQuestDraftRoomIfNone: vi.fn(),
  linkQuestRoomIfNone: vi.fn(),
  replaceExpiredQuestRoomClaim: vi.fn(),
  replaceExpiredQuestDraftRoomClaim: vi.fn(),
}));
vi.mock('../../../space/server/queries', () => ({
  findSpaceBySlug: vi.fn(async () => ({ id: 3, slug: 'sandbox' })),
}));
vi.mock('../../../matrix/server/person-matrix-user-id', () => ({
  resolvePersonMatrixUserId: vi.fn(),
}));

import { createBotOwnedRoomAction } from '../../../matrix/server/actions';
import { documents, spaceQuests } from '@hypha-platform/storage-postgres';
import {
  QUEST_ROOM_CLAIM_PREFIX,
  QUEST_ROOM_CLAIM_TTL_MS,
} from '../../quest-room-id';
import { ensureQuestRoom } from '../ensure-quest-room';
import {
  linkDocumentChatRoomIfNone,
  linkQuestRoomIfNone,
  replaceExpiredQuestRoomClaim,
} from '../link-quest-room';
import type { DatabaseInstance } from '../../../common/server/types';

const createRoom = vi.mocked(createBotOwnedRoomAction);
const linkQuest = vi.mocked(linkQuestRoomIfNone);
const linkDocument = vi.mocked(linkDocumentChatRoomIfNone);
const replaceClaim = vi.mocked(replaceExpiredQuestRoomClaim);

const QUEST = {
  id: 4,
  spaceId: 3,
  name: 'Garden',
  chatRoomId: null as string | null,
  proposalDocumentId: 9 as number | null,
  creatorPersonId: 7,
  leadPersonId: 7,
};

function dbWith(
  quest: typeof QUEST | null,
  documentRoom: string | null = null,
) {
  const chain = {
    from(table: unknown) {
      return {
        where() {
          const rows =
            table === spaceQuests
              ? quest
                ? [{ ...quest }]
                : []
              : table === documents
              ? [{ chatRoomId: documentRoom }]
              : [];
          return Object.assign(Promise.resolve(rows), {
            limit: async () => rows.slice(0, 1),
          });
        },
      };
    },
  };
  return { select: () => chain } as unknown as DatabaseInstance;
}

describe('ensureQuestRoom', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    linkDocument.mockResolvedValue({ linked: true, roomId: '!new:hs' });
  });

  it('does not create a room while a live provisioning claim is stored', async () => {
    const claim = `${QUEST_ROOM_CLAIM_PREFIX}${Date.now()}:abc`;
    const result = await ensureQuestRoom(
      { spaceSlug: 'sandbox', questSlug: 'garden' },
      { db: dbWith({ ...QUEST, chatRoomId: claim }) },
    );
    expect(result).toEqual({ ok: false, reason: 'provisioning' });
    expect(createRoom).not.toHaveBeenCalled();
  });

  it('adopts document room B without creating another room', async () => {
    linkQuest.mockResolvedValueOnce({ linked: true, roomId: '!room-b:hs' });
    const result = await ensureQuestRoom(
      { spaceSlug: 'sandbox', questSlug: 'garden' },
      { db: dbWith(QUEST, '!room-b:hs') },
    );
    expect(result).toEqual({
      ok: true,
      roomId: '!room-b:hs',
      created: false,
    });
    expect(createRoom).not.toHaveBeenCalled();
    expect(linkQuest).toHaveBeenCalledWith(
      { questId: 4, spaceId: 3, roomId: '!room-b:hs' },
      expect.anything(),
    );
  });

  it('logs and keeps document room B when copying a stored quest room loses', async () => {
    linkDocument.mockResolvedValueOnce({
      linked: false,
      roomId: '!room-b:hs',
    });
    const result = await ensureQuestRoom(
      { spaceSlug: 'sandbox', questSlug: 'garden' },
      {
        db: dbWith({ ...QUEST, chatRoomId: '!room-a:hs' }, '!room-b:hs'),
      },
    );
    expect(result).toEqual({
      ok: true,
      roomId: '!room-a:hs',
      created: false,
    });
    expect(createRoom).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(
      '[quest-room] document already holds a different room',
      expect.objectContaining({
        questRoomId: '!room-a:hs',
        documentRoomId: '!room-b:hs',
      }),
    );
  });

  it('cleans up a created room when another writer already linked a winner', async () => {
    createRoom.mockResolvedValueOnce({ roomId: '!created:hs' });
    linkQuest.mockResolvedValueOnce({ linked: false, roomId: '!winner:hs' });
    const result = await ensureQuestRoom(
      { spaceSlug: 'sandbox', questSlug: 'garden' },
      { db: dbWith({ ...QUEST, proposalDocumentId: null }) },
    );
    expect(result).toEqual({
      ok: true,
      roomId: '!winner:hs',
      created: false,
    });
    expect(console.warn).toHaveBeenCalledWith(
      '[quest-room] unused created room left unlinked',
      expect.objectContaining({
        unusedRoomId: '!created:hs',
        keptRoomId: '!winner:hs',
      }),
    );
  });

  it('replaces an expired provisioning claim instead of using link-if-none', async () => {
    const expired = `${QUEST_ROOM_CLAIM_PREFIX}${
      Date.now() - QUEST_ROOM_CLAIM_TTL_MS - 5_000
    }:abc`;
    createRoom.mockResolvedValueOnce({ roomId: '!new:hs' });
    replaceClaim.mockResolvedValueOnce({ linked: true, roomId: '!new:hs' });
    const result = await ensureQuestRoom(
      { spaceSlug: 'sandbox', questSlug: 'garden' },
      {
        db: dbWith({
          ...QUEST,
          chatRoomId: expired,
          proposalDocumentId: null,
        }),
      },
    );
    expect(result).toEqual({ ok: true, roomId: '!new:hs', created: true });
    expect(replaceClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        questId: 4,
        expiredClaim: expired,
        roomId: '!new:hs',
      }),
      expect.anything(),
    );
    expect(linkQuest).not.toHaveBeenCalled();
  });
});
