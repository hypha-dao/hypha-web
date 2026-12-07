import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../../matrix/server/actions', () => ({
  createBotOwnedRoomAction: vi.fn(),
}));
vi.mock('../link-deal-room', () => ({
  linkDealRoomIfNone: vi.fn(),
}));
vi.mock('../invite-deal-chat-members', () => ({
  inviteDealChatMembers: vi.fn(),
}));
vi.mock('../queries', () => ({
  findDealById: vi.fn(),
}));
vi.mock('../../../matrix/server/person-matrix-user-id', () => ({
  resolvePersonMatrixUserId: vi.fn(),
}));

import { createBotOwnedRoomAction } from '../../../matrix/server/actions';
import { HYPHA_ROOM_TYPES } from '../../../matrix/room-types';
import { ensureDealRoom } from '../ensure-deal-room';
import { linkDealRoomIfNone } from '../link-deal-room';
import type { DatabaseInstance } from '../../../server';

const createRoom = vi.mocked(createBotOwnedRoomAction);
const link = vi.mocked(linkDealRoomIfNone);

const DEAL = {
  id: 42,
  spaceId: 7,
  ownerId: 3,
  title: 'Acme',
  chatRoomId: null as string | null,
};

function dbWith(rows: (typeof DEAL)[]) {
  const chain = {
    from: () => chain,
    where: () => chain,
    limit: async () => rows,
  };
  return { select: () => chain } as unknown as DatabaseInstance;
}

describe('ensureDealRoom', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('returns the stored room without creating another', async () => {
    const result = await ensureDealRoom(
      { dealId: 42, spaceId: 7 },
      { db: dbWith([{ ...DEAL, chatRoomId: ' !stored:hs ' }]) },
    );
    expect(result).toEqual({ ok: true, roomId: '!stored:hs', created: false });
    expect(createRoom).not.toHaveBeenCalled();
    expect(link).not.toHaveBeenCalled();
  });

  it('creates a pipeline room and links it when the item has none', async () => {
    createRoom.mockResolvedValueOnce({ roomId: '!new:hs' });
    link.mockResolvedValueOnce({ linked: true, roomId: '!new:hs' });
    const resolveAdmin = vi.fn(async () => '@owner:hs');
    const result = await ensureDealRoom(
      { dealId: 42, spaceId: 7, resolveAdmin },
      { db: dbWith([{ ...DEAL, chatRoomId: '   ' }]) },
    );
    expect(result).toEqual({ ok: true, roomId: '!new:hs', created: true });
    expect(createRoom).toHaveBeenCalledWith({
      title: 'Acme',
      grantPl100ToMatrixUserId: '@owner:hs',
      roomType: HYPHA_ROOM_TYPES.pipeline,
    });
    expect(link).toHaveBeenCalledWith(
      { dealId: 42, spaceId: 7, roomId: '!new:hs' },
      expect.anything(),
    );
  });

  it('reports not found when the item is missing', async () => {
    const result = await ensureDealRoom(
      { dealId: 42, spaceId: 7 },
      { db: dbWith([]) },
    );
    expect(result).toEqual({ ok: false, reason: 'not_found' });
  });
});
