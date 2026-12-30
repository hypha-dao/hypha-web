import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../data-access/person-matrix', async () => ({
  MatrixRequestError: (await import('../../matrix/server/room-session'))
    .MatrixRequestError,
}));
vi.mock('../../data-access/signal-discussions', () => ({}));

import { MatrixRequestError } from '../../matrix/server/room-session';
import { MESSAGES_CONCURRENCY } from '../messages/inspect';
import {
  boundedReads,
  mapRooms,
  MESSAGES_READ_BUDGET_MS,
  READ_BUDGET_ERRCODE,
} from '../messages/room-reads';

const START = Date.parse('2026-01-01T00:00:00Z');
const limited = (retryAfterMs: number | null) =>
  new MatrixRequestError(429, 'M_LIMIT_EXCEEDED', retryAfterMs);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The outcome of a read and how long it waited. */
async function timed(joinedRooms: () => Promise<string[]>, budgetMs = 60_000) {
  const session = boundedReads({ joinedRooms } as never, START + budgetMs);
  const outcome = session.joinedRooms().then(
    (value) => ({ value, ms: Date.now() - START }),
    (error) => ({ error, ms: Date.now() - START }),
  );
  await vi.runAllTimersAsync();
  return outcome;
}

describe('boundedReads', () => {
  it('waits as long as the homeserver asks, then retries', async () => {
    const read = vi
      .fn()
      .mockRejectedValueOnce(limited(300))
      .mockResolvedValue(['!r:x']);
    expect(await timed(read)).toEqual({ value: ['!r:x'], ms: 300 });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('caps each wait at a second and gives up after two retries', async () => {
    const read = vi.fn().mockRejectedValue(limited(30_000));
    expect(await timed(read)).toMatchObject({
      error: { status: 429 },
      ms: 2_000,
    });
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('waits half a second when the homeserver names no time', async () => {
    const read = vi
      .fn()
      .mockRejectedValueOnce(limited(null))
      .mockResolvedValue([]);
    expect(await timed(read)).toEqual({ value: [], ms: 500 });
  });

  it.each([0, 401, 403, 500])('does not retry %i', async (status) => {
    const read = vi
      .fn()
      .mockRejectedValue(new MatrixRequestError(status, null));
    expect(await timed(read)).toMatchObject({ error: { status }, ms: 0 });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('holds back every read of the session while the homeserver asks to wait', async () => {
    const joinedRooms = vi
      .fn()
      .mockRejectedValueOnce(limited(400))
      .mockResolvedValue([]);
    const sentAt: number[] = [];
    const roomType = vi.fn(async () => {
      sentAt.push(Date.now() - START);
      return null;
    });
    const session = boundedReads(
      { joinedRooms, roomType } as never,
      START + 60_000,
    );
    const first = session.joinedRooms();
    await vi.advanceTimersByTimeAsync(100);
    const second = session.roomType('!r:x');
    await vi.runAllTimersAsync();
    await Promise.all([first, second]);
    expect(sentAt).toEqual([400]);
  });

  it('holds back the other reads after the last 429 of a read that gives up', async () => {
    const joinedRooms = vi.fn().mockRejectedValue(limited(300));
    const sentAt: number[] = [];
    const roomType = vi.fn(async () => {
      sentAt.push(Date.now() - START);
      return null;
    });
    const session = boundedReads(
      { joinedRooms, roomType } as never,
      START + 60_000,
    );
    const first = session.joinedRooms().then(
      () => null,
      (error) => ({ error, ms: Date.now() - START }),
    );
    // Sent at 0, 300 and 600: the third 429 is not retried, and asks for 300 ms more.
    await vi.advanceTimersByTimeAsync(650);
    expect(await first).toMatchObject({ error: { status: 429 }, ms: 600 });
    expect(joinedRooms).toHaveBeenCalledTimes(3);
    const second = session.roomType('!r:x');
    await vi.runAllTimersAsync();
    await second;
    expect(sentAt).toEqual([900]);
  });

  it('does not wait past the time budget, and sends nothing after it', async () => {
    const read = vi.fn().mockRejectedValue(limited(1_000));
    expect(await timed(read, 1_500)).toMatchObject({
      error: { status: 429 },
      ms: 1_000,
    });
    expect(read).toHaveBeenCalledTimes(2);
    const late = vi.fn();
    expect(await timed(late, 0)).toMatchObject({
      error: { status: 0, errcode: READ_BUDGET_ERRCODE },
    });
    expect(late).not.toHaveBeenCalled();
  });
});

describe('mapRooms', () => {
  it('reads at most four rooms at once', () => {
    expect(MESSAGES_CONCURRENCY).toBe(4);
  });

  it('starts the next room only when one of the four in flight completes', async () => {
    const started: number[] = [];
    const finish: (() => void)[] = [];
    const outcome = mapRooms(
      [0, 1, 2, 3, 4, 5],
      { concurrency: MESSAGES_CONCURRENCY, step: 'read', log: 'log' },
      (room) => {
        started.push(room);
        return new Promise<number>((resolve) => {
          finish[room] = () => resolve(room);
        });
      },
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual([0, 1, 2, 3]);

    finish[2]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual([0, 1, 2, 3, 4]);

    finish[0]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual([0, 1, 2, 3, 4, 5]);

    for (const room of [1, 3, 4, 5]) finish[room]!();
    expect(await outcome).toEqual({
      results: [0, 1, 2, 3, 4, 5],
      partial: false,
    });
  });

  it('ends inside the time budget when a large inbox is rate limited throughout', async () => {
    const read = vi.fn().mockRejectedValue(limited(1_000));
    const session = boundedReads(
      { roomType: read } as never,
      START + MESSAGES_READ_BUDGET_MS,
    );
    const rooms = Array.from({ length: 500 }, (_, i) => `!r${i}:x`);
    const outcome = mapRooms(
      rooms,
      { concurrency: MESSAGES_CONCURRENCY, step: 'inspect', log: 'log' },
      (roomId) => session.roomType(roomId),
    ).then(
      () => null,
      (error) => ({ error, ms: Date.now() - START }),
    );
    await vi.runAllTimersAsync();
    const r = await outcome;
    expect(r?.error).toMatchObject({ status: 429 });
    expect(r?.ms).toBeLessThanOrEqual(MESSAGES_READ_BUDGET_MS);
    // One line per kind of failure, not one per room.
    expect(vi.mocked(console.error).mock.calls).toEqual([
      ['log', expect.objectContaining({ status: 429 })],
      ['log', expect.objectContaining({ errcode: READ_BUDGET_ERRCODE })],
    ]);
  });

  it('no rooms is an empty result, not a failure', async () => {
    const r = await mapRooms(
      [],
      { concurrency: 4, step: 'read', log: 'log' },
      async () => 1,
    );
    expect(r).toEqual({ results: [], partial: false });
  });
});
