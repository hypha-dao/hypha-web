import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../../matrix/server/actions', () => ({
  createBotOwnedRoomAction: vi.fn(),
}));
vi.mock('../link-signal-room', () => ({
  linkSignalRoomIfNone: vi.fn(),
}));

import { createBotOwnedRoomAction } from '../../../matrix/server/actions';
import { HYPHA_ROOM_TYPES } from '../../../matrix/room-types';
import { ensureSignalRoom } from '../ensure-signal-room';
import { linkSignalRoomIfNone } from '../link-signal-room';
import type { DatabaseInstance } from '../../../server';

const createRoom = vi.mocked(createBotOwnedRoomAction);
const link = vi.mocked(linkSignalRoomIfNone);

type Row = {
  id: number;
  spaceId: number | null;
  creatorId: number | null;
  title: string;
  roomId: string | null;
};

const SIGNAL: Row = {
  id: 7_654_321,
  spaceId: 3_141_592,
  creatorId: 2_718_281,
  title: 'Fix the roof',
  roomId: null,
};

function dbWith(rows: Row[]) {
  const chain = {
    from: () => chain,
    where: () => chain,
    limit: async () => rows,
  };
  return { select: () => chain } as unknown as DatabaseInstance;
}

describe('ensureSignalRoom', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('returns the stored room without creating or linking anything', async () => {
    const resolveAdmin = vi.fn();
    const result = await ensureSignalRoom(
      { slug: 'fix-the-roof', resolveAdmin },
      { db: dbWith([{ ...SIGNAL, roomId: ' !stored:hs ' }]) },
    );
    expect(result).toEqual({ ok: true, roomId: '!stored:hs', created: false });
    expect(createRoom).not.toHaveBeenCalled();
    expect(link).not.toHaveBeenCalled();
    expect(resolveAdmin).not.toHaveBeenCalled();
  });

  it('creates a signal room and links it when the signal has none', async () => {
    createRoom.mockResolvedValueOnce({ roomId: '!new:hs' });
    link.mockResolvedValueOnce({ linked: true, roomId: '!new:hs' });
    const resolveAdmin = vi.fn(async () => '@creator:hs');
    const result = await ensureSignalRoom(
      { slug: 'fix-the-roof', resolveAdmin },
      { db: dbWith([{ ...SIGNAL, roomId: '   ' }]) },
    );
    expect(result).toEqual({ ok: true, roomId: '!new:hs', created: true });
    expect(resolveAdmin).toHaveBeenCalledWith({ creatorId: SIGNAL.creatorId });
    expect(createRoom).toHaveBeenCalledWith({
      title: 'Fix the roof',
      grantPl100ToMatrixUserId: '@creator:hs',
      roomType: HYPHA_ROOM_TYPES.signal,
    });
    expect(link).toHaveBeenCalledWith(
      { signalId: SIGNAL.id, spaceId: SIGNAL.spaceId, roomId: '!new:hs' },
      expect.anything(),
    );
  });

  it('gives nobody full rights when no admin is named', async () => {
    createRoom.mockResolvedValueOnce({ roomId: '!new:hs' });
    link.mockResolvedValueOnce({ linked: true, roomId: '!new:hs' });
    await ensureSignalRoom(
      { slug: 'fix-the-roof', resolveAdmin: async () => null },
      { db: dbWith([SIGNAL]) },
    );
    expect(createRoom.mock.calls[0]![0].grantPl100ToMatrixUserId).toBe(
      undefined,
    );
  });

  it('returns the room another request linked first, and logs the lost link', async () => {
    createRoom.mockResolvedValueOnce({ roomId: '!mine:hs' });
    link.mockResolvedValueOnce({ linked: false, roomId: '!winner:hs' });
    const result = await ensureSignalRoom(
      { slug: 'fix-the-roof' },
      { db: dbWith([SIGNAL]) },
    );
    expect(result).toEqual({ ok: true, roomId: '!winner:hs', created: false });
    expect(console.warn).toHaveBeenCalledWith(
      '[signal-room] link lost; using the stored room',
      {
        signalId: SIGNAL.id,
        storedRoomId: '!winner:hs',
        unusedRoomId: '!mine:hs',
      },
    );
  });

  it('fails when the room cannot be created, without linking', async () => {
    createRoom.mockResolvedValueOnce(null);
    const result = await ensureSignalRoom(
      { slug: 'fix-the-roof' },
      { db: dbWith([SIGNAL]) },
    );
    expect(result).toEqual({ ok: false, reason: 'create_failed' });
    expect(link).not.toHaveBeenCalled();
  });

  it('fails when the signal is gone by the time it links', async () => {
    createRoom.mockResolvedValueOnce({ roomId: '!mine:hs' });
    link.mockResolvedValueOnce({ linked: false, roomId: null });
    const result = await ensureSignalRoom(
      { slug: 'fix-the-roof' },
      { db: dbWith([SIGNAL]) },
    );
    expect(result).toEqual({ ok: false, reason: 'link_failed' });
  });

  it('creates no room when the admin lookup fails, so a retry can still give the rights', async () => {
    const result = await ensureSignalRoom(
      {
        slug: 'fix-the-roof',
        resolveAdmin: async () => {
          throw new Error('database down');
        },
      },
      { db: dbWith([SIGNAL]) },
    );
    expect(result).toEqual({ ok: false, reason: 'admin_lookup_failed' });
    expect(createRoom).not.toHaveBeenCalled();
    expect(link).not.toHaveBeenCalled();
  });

  it('logs the room it made when the link write is not confirmed', async () => {
    createRoom.mockResolvedValueOnce({ roomId: '!mine:hs' });
    link.mockRejectedValueOnce(new TypeError('connection lost'));
    const result = await ensureSignalRoom(
      { slug: 'fix-the-roof' },
      { db: dbWith([SIGNAL]) },
    );
    expect(result).toEqual({ ok: false, reason: 'link_failed' });
    expect(console.warn).toHaveBeenCalledWith(
      '[signal-room] link not confirmed',
      {
        signalId: SIGNAL.id,
        createdRoomId: '!mine:hs',
        error: 'TypeError',
      },
    );
  });

  it('refuses a signal that does not exist or has no space', async () => {
    expect(
      await ensureSignalRoom({ slug: 'nope' }, { db: dbWith([]) }),
    ).toEqual({ ok: false, reason: 'not_found' });
    expect(
      await ensureSignalRoom(
        { slug: 'fix-the-roof' },
        { db: dbWith([{ ...SIGNAL, spaceId: null }]) },
      ),
    ).toEqual({ ok: false, reason: 'not_found' });
    expect(createRoom).not.toHaveBeenCalled();
  });
});
