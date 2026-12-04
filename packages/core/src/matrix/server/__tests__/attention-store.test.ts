import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const http = vi.hoisted(() => ({
  homeserver: 'https://matrix.example' as string | null,
  token: 'as-token' as string | null,
  store: new Map<string, unknown>(),
  get: vi.fn(),
  put: vi.fn(),
}));
vi.mock('../matrix-http-client', () => ({
  getMatrixHomeserverUrl: () => http.homeserver,
  getMatrixBotAsToken: () => http.token,
  matrixGetAccountDataAsUser: (...a: unknown[]) => http.get(...a),
  matrixPutAccountDataAsUser: (...a: unknown[]) => http.put(...a),
}));

import { recordAttention } from '../attention-store';

const NOW = Date.UTC(2026, 11, 2, 12);
const ROOM = '!room:hs';
const SENDER = '@dev_privy_a:hs';
const ME = '@dev_privy_b:hs';

beforeEach(() => {
  vi.clearAllMocks();
  http.homeserver = 'https://matrix.example';
  http.token = 'as-token';
  http.store.clear();
  http.get.mockImplementation(
    async (user: string) => http.store.get(user) ?? null,
  );
  http.put.mockImplementation(
    async (user: string, _type: string, content: unknown) => {
      http.store.set(user, content);
    },
  );
});

describe('recordAttention (#2864)', () => {
  it('a mention writes an entry into each mentioned person’s own account data, as that person, with the AS token', async () => {
    const r = await recordAttention(
      {
        roomId: ROOM,
        eventId: '$m',
        senderMxid: SENDER,
        mentionedMxids: [ME, ME, SENDER],
        ts: NOW - 1,
      },
      { now: NOW },
    );
    expect(r).toEqual({ handled: 2, failed: 0 });
    expect(http.put).toHaveBeenCalledWith(
      ME,
      'io.hypha.attention',
      { rooms: { [ROOM]: { eventId: '$m', ts: NOW - 1 } } },
      'as-token',
      'https://matrix.example',
    );
    // the sender named themselves too (#2873): one write for them, the entry of this message
    expect(http.put).toHaveBeenCalledTimes(2);
    expect(http.store.get(SENDER)).toEqual({
      rooms: { [ROOM]: { eventId: '$m', ts: NOW - 1 } },
    });
  });

  it('a sender who does not name themselves gets no entry for their own message', async () => {
    await recordAttention(
      {
        roomId: ROOM,
        eventId: '$m',
        senderMxid: SENDER,
        mentionedMxids: [ME],
        ts: NOW - 1,
      },
      { now: NOW },
    );
    expect(http.store.has(SENDER)).toBe(false);
  });

  it('naming themselves clears the sender’s older entry and leaves the entry of this message (#2873)', async () => {
    http.store.set(SENDER, {
      rooms: { [ROOM]: { eventId: '$old', ts: NOW - 100 } },
    });
    await recordAttention(
      {
        roomId: ROOM,
        eventId: '$m',
        senderMxid: SENDER,
        mentionedMxids: [SENDER],
        ts: NOW - 1,
      },
      { now: NOW },
    );
    expect(http.store.get(SENDER)).toEqual({
      rooms: { [ROOM]: { eventId: '$m', ts: NOW - 1 } },
    });
  });

  it('a later message, reaction or vote-free reply by the person ends their own mention (#2873)', async () => {
    await recordAttention(
      {
        roomId: ROOM,
        eventId: '$m',
        senderMxid: SENDER,
        mentionedMxids: [SENDER],
        ts: NOW - 10,
      },
      { now: NOW },
    );
    await recordAttention(
      {
        roomId: ROOM,
        eventId: '$reply',
        senderMxid: SENDER,
        mentionedMxids: [],
        ts: NOW,
      },
      { now: NOW },
    );
    expect(http.store.get(SENDER)).toEqual({ rooms: {} });
  });

  it('an older response replayed out of order never clears a newer self-mention (#2873)', async () => {
    http.store.set(SENDER, {
      rooms: { [ROOM]: { eventId: '$new', ts: NOW - 1 } },
    });
    await recordAttention(
      {
        roomId: ROOM,
        eventId: '$older',
        senderMxid: SENDER,
        mentionedMxids: [],
        ts: NOW - 50,
      },
      { now: NOW },
    );
    expect(http.store.get(SENDER)).toEqual({
      rooms: { [ROOM]: { eventId: '$new', ts: NOW - 1 } },
    });
  });

  it('a self-mention older than 30 days is not recorded', async () => {
    const old = NOW - 31 * 24 * 60 * 60 * 1000;
    await recordAttention(
      {
        roomId: ROOM,
        eventId: '$m',
        senderMxid: SENDER,
        mentionedMxids: [SENDER],
        ts: old,
      },
      { now: NOW },
    );
    expect(http.store.has(SENDER)).toBe(false);
  });

  it('the sender writing or reacting afterwards clears their entry; nothing else is written', async () => {
    http.store.set(ME, {
      rooms: {
        [ROOM]: { eventId: '$m', ts: NOW - 10 },
        '!other:hs': { eventId: '$o', ts: NOW - 10 },
      },
    });
    await recordAttention(
      {
        roomId: ROOM,
        eventId: '$r',
        senderMxid: ME,
        mentionedMxids: [],
        ts: NOW,
      },
      { now: NOW },
    );
    expect(http.store.get(ME)).toEqual({
      rooms: { '!other:hs': { eventId: '$o', ts: NOW - 10 } },
    });
  });

  it('nothing to change writes nothing', async () => {
    await recordAttention(
      {
        roomId: ROOM,
        eventId: '$r',
        senderMxid: ME,
        mentionedMxids: [],
        ts: NOW,
      },
      { now: NOW },
    );
    expect(http.get).toHaveBeenCalledTimes(1);
    expect(http.put).not.toHaveBeenCalled();
  });

  it('one person failing (outside the namespace) does not stop the others and never throws', async () => {
    http.put.mockImplementation(
      async (user: string, _t: string, content: unknown) => {
        if (user === '@outside:hs') throw new Error('M_EXCLUSIVE');
        http.store.set(user, content);
      },
    );
    const r = await recordAttention(
      {
        roomId: ROOM,
        eventId: '$m',
        senderMxid: SENDER,
        mentionedMxids: ['@outside:hs', ME],
        ts: NOW,
      },
      { now: NOW },
    );
    expect(r).toEqual({ handled: 2, failed: 1 });
    expect(http.store.get(ME)).toBeTruthy();
  });

  it('without Matrix configured nothing is asked', async () => {
    http.token = null;
    expect(
      await recordAttention(
        {
          roomId: ROOM,
          eventId: '$m',
          senderMxid: SENDER,
          mentionedMxids: [ME],
          ts: NOW,
        },
        { now: NOW },
      ),
    ).toEqual({ handled: 0, failed: 0 });
    expect(http.get).not.toHaveBeenCalled();
  });
});
