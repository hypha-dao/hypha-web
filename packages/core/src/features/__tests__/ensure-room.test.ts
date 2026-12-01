import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const createRoom = vi.fn();
const join = vi.fn();
vi.mock('../../data-access/person-matrix', async () => ({
  MatrixRequestError: (await import('../../matrix/server/room-session'))
    .MatrixRequestError,
  createBotSignalRoom: (...a: unknown[]) => createRoom(...a),
  joinPersonToRoom: (...a: unknown[]) => join(...a),
}));
const link = vi.fn();
vi.mock('../../data-access/signal-discussions', () => ({
  linkSignalRoomIfNone: (_r: unknown, ...a: unknown[]) => link(...a),
}));

import { ensureSignalRoom } from '../signal-discussion/ensure-room';
import { MatrixRequestError } from '../../matrix/server/room-session';

const NEW = '!new:matrix.example';
const OTHER = '!other:matrix.example';
const CREATOR = '@prod_privy_did_privy_me:matrix.example';
const request = { actor: { kind: 'guest' } } as never;
const bot = { leave: vi.fn() };
const run = (over: Record<string, unknown> = {}) =>
  ensureSignalRoom(request, {
    signal: { id: 1, title: 'Water' },
    spaceId: 5,
    admin: CREATOR,
    ...over,
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  createRoom.mockResolvedValue({ roomId: NEW, bot });
  link.mockResolvedValue({ linked: true, roomId: NEW });
  join.mockResolvedValue(true);
});

describe('ensureSignalRoom', () => {
  it('creates a signal room with the admin, links it once, and joins the creator', async () => {
    const r = await run({ joinAfterCreate: CREATOR });
    expect(r).toEqual({ kind: 'ready', roomId: NEW, created: true, bot });
    expect(createRoom).toHaveBeenCalledWith({
      title: 'Water',
      type: 'io.hypha.room.signal',
      admin: CREATOR,
    });
    expect(link).toHaveBeenCalledWith({ signalId: 1, spaceId: 5, roomId: NEW });
    expect(join).toHaveBeenCalledWith({
      roomId: NEW,
      matrixUserId: CREATOR,
      bot,
    });
    // The join comes after the link: nobody is added to a room that is not the signal's.
    expect(link.mock.invocationCallOrder[0]!).toBeLessThan(
      join.mock.invocationCallOrder[0]!,
    );
    expect(bot.leave).not.toHaveBeenCalled();
  });

  it('joins nobody unless asked', async () => {
    await run();
    expect(join).not.toHaveBeenCalled();
  });

  it('a failed join leaves the room ready', async () => {
    join.mockRejectedValue(new MatrixRequestError(500, null));
    const r = await run({ joinAfterCreate: CREATOR });
    expect(r).toMatchObject({ kind: 'ready', roomId: NEW, created: true });
  });

  it('when another call linked first: uses that room, leaves its own, joins nobody', async () => {
    link.mockResolvedValue({ linked: false, roomId: OTHER });
    const r = await run({ joinAfterCreate: CREATOR });
    expect(r).toEqual({
      kind: 'ready',
      roomId: OTHER,
      created: false,
      bot: null,
    });
    expect(bot.leave).toHaveBeenCalledWith(NEW);
    expect(join).not.toHaveBeenCalled();
  });

  it('when the signal was archived meanwhile: not ready, the room is left', async () => {
    link.mockResolvedValue({ linked: false, roomId: null });
    expect(await run()).toEqual({ kind: 'not_ready' });
    expect(bot.leave).toHaveBeenCalledWith(NEW);
  });

  it('a failed leave changes nothing', async () => {
    link.mockResolvedValue({ linked: false, roomId: OTHER });
    bot.leave.mockRejectedValueOnce(new MatrixRequestError(0, null));
    expect(await run()).toMatchObject({ kind: 'ready', roomId: OTHER });
  });

  it('no bot, a failed create or a failed link: not ready, never thrown', async () => {
    createRoom.mockResolvedValueOnce(null);
    expect(await run()).toEqual({ kind: 'not_ready' });
    createRoom.mockRejectedValueOnce(new MatrixRequestError(500, null));
    expect(await run()).toEqual({ kind: 'not_ready' });
    link.mockRejectedValueOnce(new Error('db down'));
    expect(await run()).toEqual({ kind: 'not_ready' });
    expect(link).toHaveBeenCalledTimes(1);
  });

  it('past the deadline: not ready', async () => {
    vi.useFakeTimers();
    createRoom.mockReturnValue(new Promise(() => undefined));
    const pending = run({ deadlineMs: 50 });
    await vi.advanceTimersByTimeAsync(60);
    expect(await pending).toEqual({ kind: 'not_ready' });
    expect(link).not.toHaveBeenCalled();
  });

  it('logs no room id, title or account', async () => {
    const error = vi.spyOn(console, 'error');
    createRoom.mockRejectedValueOnce(new MatrixRequestError(500, 'M_X'));
    await run();
    link.mockResolvedValue({ linked: false, roomId: OTHER });
    bot.leave.mockRejectedValueOnce(new MatrixRequestError(0, null));
    await run();
    expect(JSON.stringify(error.mock.calls)).not.toMatch(
      /matrix\.example|Water|privy/,
    );
  });
});
