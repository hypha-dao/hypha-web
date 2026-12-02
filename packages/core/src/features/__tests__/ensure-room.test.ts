import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const createRoom = vi.fn();
const finish = vi.fn();
const join = vi.fn();
vi.mock('../../data-access/person-matrix', async () => ({
  MatrixRequestError: (await import('../../matrix/server/room-session'))
    .MatrixRequestError,
  createBotRoom: (...a: unknown[]) => createRoom(...a),
  finishBotRoom: (...a: unknown[]) => finish(...a),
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
const never = () => new Promise<never>(() => undefined);

beforeEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  createRoom.mockResolvedValue({ roomId: NEW, bot });
  link.mockResolvedValue({ linked: true, roomId: NEW });
  join.mockResolvedValue(true);
  finish.mockResolvedValue(undefined);
});

describe('ensureSignalRoom', () => {
  it('creates a signal room, links it, then joins the creator and sets the rights', async () => {
    let linked!: (value: { linked: boolean; roomId: string }) => void;
    link.mockReturnValue(new Promise((resolve) => (linked = resolve)));
    const pending = run({ joinAdmin: true });
    // Nobody, not even another bot, is added to a room before it is the signal's.
    await vi.waitFor(() => expect(link).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(join).not.toHaveBeenCalled();
    expect(finish).not.toHaveBeenCalled();
    linked({ linked: true, roomId: NEW });
    expect(await pending).toEqual({
      kind: 'ready',
      roomId: NEW,
      bot,
      joinedAdmin: true,
    });
    expect(createRoom).toHaveBeenCalledWith({
      title: 'Water',
      type: 'io.hypha.room.signal',
    });
    expect(link).toHaveBeenCalledWith({ signalId: 1, spaceId: 5, roomId: NEW });
    expect(join).toHaveBeenCalledWith({
      roomId: NEW,
      matrixUserId: CREATOR,
      bot,
    });
    expect(finish).toHaveBeenCalledWith({ roomId: NEW, bot, admin: CREATOR });
    expect(bot.leave).not.toHaveBeenCalled();
  });

  it('joins nobody unless asked', async () => {
    await run();
    expect(join).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it('the rights are set after the response when the platform allows it', async () => {
    finish.mockReturnValue(never());
    const keepAlive = vi.fn();
    expect(await run({ keepAlive })).toMatchObject({ kind: 'ready' });
    expect(keepAlive).toHaveBeenCalledTimes(1);
  });

  it('a creator lookup that fails starts no room, so a retry can give the rights', async () => {
    const r = await run({
      admin: Promise.reject(new Error('db down')),
      joinAdmin: true,
    });
    expect(r).toEqual({ kind: 'not_ready' });
    expect(createRoom).not.toHaveBeenCalled();
    expect(link).not.toHaveBeenCalled();
  });

  it('a creator without an account: the room is started, without them', async () => {
    const r = await run({ admin: Promise.resolve(null), joinAdmin: true });
    expect(r).toMatchObject({ kind: 'ready', roomId: NEW });
    expect(join).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith({ roomId: NEW, bot, admin: null });
  });

  it.each([
    ['throws', () => join.mockRejectedValue(new MatrixRequestError(500, null))],
    ['is refused', () => join.mockResolvedValue(false)],
  ])('a join that %s leaves the room ready and is logged', async (_n, set) => {
    set();
    expect(await run({ joinAdmin: true })).toMatchObject({ kind: 'ready' });
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it('when another call linked first: uses that room, leaves its own, adds nobody', async () => {
    link.mockResolvedValue({ linked: false, roomId: OTHER });
    const r = await run({ joinAdmin: true });
    expect(r).toEqual({ kind: 'ready', roomId: OTHER, bot: null });
    expect(bot.leave).toHaveBeenCalledWith(NEW);
    expect(join).not.toHaveBeenCalled();
    expect(finish).not.toHaveBeenCalled();
  });

  it('when the signal is gone meanwhile: not ready, the room is left', async () => {
    link.mockResolvedValue({ linked: false, roomId: null });
    expect(await run()).toEqual({ kind: 'not_ready' });
    expect(bot.leave).toHaveBeenCalledWith(NEW);
  });

  it('a failed leave changes nothing', async () => {
    link.mockResolvedValue({ linked: false, roomId: OTHER });
    bot.leave.mockRejectedValueOnce(new MatrixRequestError(0, null));
    expect(await run()).toMatchObject({ kind: 'ready', roomId: OTHER });
  });

  it('a link whose answer was lost is asked again: its own room is never left', async () => {
    link
      .mockRejectedValueOnce(new Error('connection lost'))
      .mockResolvedValueOnce({ linked: false, roomId: NEW });
    expect(await run()).toEqual({
      kind: 'ready',
      roomId: NEW,
      bot,
      joinedAdmin: false,
    });
    expect(bot.leave).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it('a link nobody can confirm: not ready, and the room is not left either', async () => {
    link.mockRejectedValue(new Error('db down'));
    expect(await run()).toEqual({ kind: 'not_ready' });
    expect(link).toHaveBeenCalledTimes(2);
    expect(bot.leave).not.toHaveBeenCalled();
  });

  it('no bot, or a failed create: not ready, never thrown', async () => {
    createRoom.mockResolvedValueOnce(null);
    expect(await run()).toEqual({ kind: 'not_ready' });
    createRoom.mockRejectedValueOnce(new MatrixRequestError(500, null));
    expect(await run()).toEqual({ kind: 'not_ready' });
    expect(link).not.toHaveBeenCalled();
  });

  it('past the deadline before the link: not ready, and the work is kept alive', async () => {
    vi.useFakeTimers();
    createRoom.mockReturnValue(never());
    const keepAlive = vi.fn();
    const pending = run({ deadlineMs: 50, keepAlive });
    await vi.advanceTimersByTimeAsync(60);
    expect(await pending).toEqual({ kind: 'not_ready' });
    expect(keepAlive).toHaveBeenCalledTimes(1);
    expect(link).not.toHaveBeenCalled();
  });

  it('past the deadline after the link: ready, whatever is still running', async () => {
    vi.useFakeTimers();
    join.mockReturnValue(never());
    const pending = run({ deadlineMs: 50, joinAdmin: true });
    await vi.advanceTimersByTimeAsync(60);
    expect(await pending).toMatchObject({ kind: 'ready', roomId: NEW, bot });
  });

  it('past the deadline while leaving an unused room: the room that won, if any', async () => {
    vi.useFakeTimers();
    bot.leave.mockReturnValue(never());
    link.mockResolvedValue({ linked: false, roomId: OTHER });
    const keepAlive = vi.fn();
    const pending = run({ deadlineMs: 50, keepAlive });
    await vi.advanceTimersByTimeAsync(60);
    expect(await pending).toEqual({ kind: 'ready', roomId: OTHER, bot: null });
    // The leave goes on after the response.
    expect(keepAlive).toHaveBeenCalledTimes(1);

    link.mockResolvedValue({ linked: false, roomId: null });
    const gone = run({ deadlineMs: 50 });
    await vi.advanceTimersByTimeAsync(60);
    expect(await gone).toEqual({ kind: 'not_ready' });
  });

  it('logs no room id, title or account', async () => {
    createRoom.mockRejectedValueOnce(new MatrixRequestError(500, 'M_X'));
    await run();
    join.mockRejectedValueOnce(new MatrixRequestError(403, 'M_X'));
    await run({ joinAdmin: true });
    link.mockResolvedValue({ linked: false, roomId: OTHER });
    bot.leave.mockRejectedValueOnce(new MatrixRequestError(0, null));
    await run();
    expect(console.error).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(
      /matrix\.example|Water|privy/,
    );
  });
});
