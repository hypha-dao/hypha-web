import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const linkQuestRoomIfNone = vi.hoisted(() => vi.fn());
const replaceExpiredQuestRoomClaim = vi.hoisted(() => vi.fn());
const linkDocumentChatRoomIfNone = vi.hoisted(() =>
  vi.fn(async ({ roomId }: { roomId: string }) => ({
    linked: true,
    roomId,
  })),
);

vi.mock('../link-quest-room', () => ({
  linkQuestRoomIfNone,
  linkDocumentChatRoomIfNone,
  replaceExpiredQuestRoomClaim,
  replaceQuestChatRoom: vi.fn(),
  replaceDocumentChatRoom: vi.fn(),
}));
vi.mock('../../../matrix/server/matrix-http-client', () => ({
  getMatrixBotAsToken: vi.fn(() => null),
  getMatrixHomeserverUrl: vi.fn(() => null),
  matrixCreateRoom: vi.fn(),
  matrixInviteUser: vi.fn(),
  matrixKickUser: vi.fn(),
  matrixSendTextMessage: vi.fn(),
}));

import {
  documents,
  people,
  spaceQuestMembers,
  spaceQuests,
} from '@hypha-platform/storage-postgres';
import { activateSpaceQuestByDocumentId } from '../mutations';
import { platformOrigin } from '../../../origin';
import {
  QUEST_ROOM_CLAIM_PREFIX,
  QUEST_ROOM_CLAIM_TTL_MS,
} from '../../quest-room-id';

const origin = platformOrigin('proposal-executed-webhook');

function sqlValues(node: unknown, out: unknown[] = []): unknown[] {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) sqlValues(item, out);
    return out;
  }
  const record = node as {
    value?: unknown;
    encoder?: unknown;
    queryChunks?: unknown[];
  };
  if ('value' in record && 'encoder' in record) {
    out.push(record.value);
    return out;
  }
  if (Array.isArray(record.queryChunks)) sqlValues(record.queryChunks, out);
  return out;
}

function dbFor(row: {
  id: number;
  status: string;
  proposalDocumentId: number;
  chatRoomId: string | null;
  spaceId?: number;
  leadPersonId?: number | null;
  leadName?: string;
  name?: string;
  creatorPersonId?: number | null;
}) {
  const quest = {
    spaceId: 3,
    leadPersonId: 7,
    leadName: 'Ada',
    name: 'Garden',
    creatorPersonId: 7,
    ...row,
  };
  const db = {
    select() {
      return {
        from(table: unknown) {
          return {
            where(filter: unknown) {
              const values = sqlValues(filter);
              let rows: unknown[] =
                table === spaceQuests
                  ? [{ ...quest }]
                  : table === documents
                  ? [{ id: 9, chatRoomId: '!doc:hs', creatorId: 7 }]
                  : table === people
                  ? [{ id: 7, name: 'Ada', surname: null, avatarUrl: null }]
                  : table === spaceQuestMembers
                  ? []
                  : [];
              if (table === documents || table === people) {
                const ids = values.filter(
                  (value): value is number => typeof value === 'number',
                );
                if (ids.length > 0) {
                  rows = (rows as Array<{ id: number }>).filter((item) =>
                    ids.includes(item.id),
                  );
                }
              }
              const promise = Promise.resolve(rows);
              return Object.assign(promise, {
                limit(count: number) {
                  return Promise.resolve(rows.slice(0, count));
                },
              });
            },
          };
        },
      };
    },
    transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        update() {
          return {
            set() {
              return {
                where() {
                  return { returning: async () => [] };
                },
              };
            },
          };
        },
        insert() {
          return { values: async () => undefined };
        },
      }),
  };
  return db as never;
}

describe('activateSpaceQuestByDocumentId room repair', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('does not adopt a document room when the quest link loses to a live claim', async () => {
    const live = `${QUEST_ROOM_CLAIM_PREFIX}${Date.now()}:abc`;
    linkQuestRoomIfNone.mockResolvedValueOnce({
      linked: false,
      roomId: live,
    });
    const count = await activateSpaceQuestByDocumentId(
      { documentId: 9 },
      {
        db: dbFor({
          id: 4,
          status: 'active',
          proposalDocumentId: 9,
          chatRoomId: live,
        }),
        origin,
      },
    );
    expect(count).toBe(0);
    expect(linkQuestRoomIfNone).toHaveBeenCalled();
    expect(replaceExpiredQuestRoomClaim).not.toHaveBeenCalled();
  });

  it('replaces an expired claim with the document room', async () => {
    const expired = `${QUEST_ROOM_CLAIM_PREFIX}${
      Date.now() - QUEST_ROOM_CLAIM_TTL_MS - 1
    }:abc`;
    replaceExpiredQuestRoomClaim.mockResolvedValueOnce({
      linked: true,
      roomId: '!doc:hs',
    });
    const count = await activateSpaceQuestByDocumentId(
      { documentId: 9 },
      {
        db: dbFor({
          id: 4,
          status: 'active',
          proposalDocumentId: 9,
          chatRoomId: expired,
        }),
        origin,
      },
    );
    expect(count).toBe(1);
    expect(replaceExpiredQuestRoomClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        questId: 4,
        expiredClaim: expired,
        roomId: '!doc:hs',
      }),
      expect.anything(),
    );
  });

  it('increments activatedCount when a missing room is repaired on a non-proposed quest', async () => {
    linkQuestRoomIfNone.mockResolvedValueOnce({
      linked: true,
      roomId: '!doc:hs',
    });
    const count = await activateSpaceQuestByDocumentId(
      { documentId: 9 },
      {
        db: dbFor({
          id: 4,
          status: 'active',
          proposalDocumentId: 9,
          chatRoomId: null,
        }),
        origin,
      },
    );
    expect(count).toBe(1);
    expect(linkQuestRoomIfNone).toHaveBeenCalled();
  });

  it('does not increment activatedCount when the document room link fails', async () => {
    linkQuestRoomIfNone.mockResolvedValueOnce({
      linked: false,
      roomId: '!other:hs',
    });
    const count = await activateSpaceQuestByDocumentId(
      { documentId: 9 },
      {
        db: dbFor({
          id: 4,
          status: 'active',
          proposalDocumentId: 9,
          chatRoomId: null,
        }),
        origin,
      },
    );
    expect(count).toBe(0);
  });
});
