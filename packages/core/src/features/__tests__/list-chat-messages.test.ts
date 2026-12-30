import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const openPerson = vi.fn();
vi.mock('../../data-access/person-matrix', async () => ({
  MatrixRequestError: (await import('../../matrix/server/room-session'))
    .MatrixRequestError,
  openPersonMatrix: (_r: unknown, ...a: unknown[]) => openPerson(...a),
  openBotMatrix: () => {
    throw new Error('Messages must never use the bot preview');
  },
  joinPersonToRoom: () => {
    throw new Error('a read must never join');
  },
}));
const people = vi.fn();
const bindings = vi.fn();
const inbox = vi.fn();
vi.mock('../../data-access/signal-discussions', () => ({
  selectMatrixAccountPeople: (_r: unknown, ...a: unknown[]) => people(...a),
  findRoomBindings: (_r: unknown, ...a: unknown[]) => bindings(...a),
}));
vi.mock('../../data-access/message-inbox', () => ({
  getMessageInboxContext: (_r: unknown, ...a: unknown[]) => inbox(...a),
}));

import { listChatMessages } from '../list-chat-messages';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import { MatrixRequestError } from '../../matrix/server/room-session';
import { MESSAGES_ROOM_CAP } from '../messages/inspect';
import { MESSAGES_READ_MAX } from '../messages/read-window';
import { EMPTY_INBOX } from '../messages/inbox';

const TEST_CHANNEL_ID = 'test-channel';
const NOW = Date.parse('2026-12-27T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const ME = '@prod_privy_did_privy_me:matrix.example';
const ANA = '@prod_privy_did_privy_ana:matrix.example';
const BO = '@prod_privy_did_privy_bo:matrix.example';
const DM = '!dm:matrix.example';
const GROUP = '!group:matrix.example';
const SIGNAL = '!signal:matrix.example';
const ARCHIVED = '!archived:matrix.example';
const OUTSIDE = '!outside:matrix.example';
const UNTYPED_GROUP = '!untyped-group:matrix.example';
const UNTYPED_SIGNAL = '!untyped-signal:matrix.example';
const NONE = {
  signalIds: [] as number[],
  sectionIds: [] as number[],
  documentIds: [] as number[],
  elsewhere: false,
};

const caller = {
  kind: 'user',
  person: { id: 7 },
  address: '0x00000000000000000000000000000000000000aa',
  via: { clientId: 'c', scopes: ['spaces:read'], spaceGrants: null },
} as never;

const message = (
  id: string,
  body: string,
  ts: number,
  sender = ANA,
  over: Record<string, unknown> = {},
) => ({
  type: 'm.room.message',
  event_id: id,
  sender,
  origin_server_ts: ts,
  content: { msgtype: 'm.text', body },
  ...over,
});

const session = (over: Record<string, unknown> = {}) => ({
  // No room answered: each one is then read on its own.
  syncRooms: vi.fn(async () => new Map<string, unknown>()),
  joinedRooms: vi.fn(async () => [DM, GROUP, SIGNAL, ARCHIVED]),
  joinedMembers: vi.fn(async (roomId: string) => {
    if (roomId === DM) {
      return [
        { userId: ME, displayName: 'Me' },
        { userId: ANA, displayName: 'Ana' },
      ];
    }
    if (roomId === UNTYPED_GROUP || roomId === UNTYPED_SIGNAL) {
      return [
        { userId: ME, displayName: 'Me' },
        { userId: ANA, displayName: 'Ana' },
        { userId: BO, displayName: 'Bo' },
      ];
    }
    return [
      { userId: ME, displayName: 'Me' },
      { userId: ANA, displayName: 'Ana' },
    ];
  }),
  roomType: vi.fn(async (roomId: string): Promise<string | null> => {
    if (roomId === DM) return HYPHA_ROOM_TYPES.dm;
    if (roomId === GROUP || roomId === ARCHIVED) return HYPHA_ROOM_TYPES.group;
    if (roomId === SIGNAL) return HYPHA_ROOM_TYPES.signal;
    return null;
  }),
  state: vi.fn(async (roomId: string, type: string) => {
    if (type === 'io.hypha.room.archived') {
      return roomId === ARCHIVED ? { archived: true } : null;
    }
    if (type === 'm.room.name') {
      return roomId === GROUP ? { name: 'Water' } : { name: 'Old' };
    }
    return null;
  }),
  messages: vi.fn(async (roomId: string) => {
    const hourAgo = NOW - HOUR;
    const twoHours = NOW - 2 * HOUR;
    const dayAgo = NOW - 25 * HOUR;
    if (roomId === DM) {
      return {
        chunk: [
          message('$fresh', 'hello', hourAgo, ANA),
          message('$old', 'yesterday', dayAgo, ME),
        ],
        end: null,
      };
    }
    if (roomId === GROUP) {
      return {
        chunk: [message('$g1', 'group hi', twoHours, ME)],
        end: null,
      };
    }
    if (roomId === ARCHIVED) {
      return {
        chunk: [message('$a1', 'archived hi', hourAgo, ANA)],
        end: null,
      };
    }
    return { chunk: [message('$s1', 'signal', hourAgo, ANA)], end: null };
  }),
  send: vi.fn(),
  join: vi.fn(),
  ...over,
});

let mine: ReturnType<typeof session>;
const run = (input: Record<string, unknown> = {}, c: unknown = caller) =>
  listChatMessages(
    { pageSize: 20, ...input } as never,
    { actor: c as never, channelId: TEST_CHANNEL_ID },
    { environment: 'production', now: () => NOW },
  );

beforeEach(() => {
  vi.clearAllMocks();
  // Only Date: the read deadline uses it, and the retry waits need the real setTimeout.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  mine = session();
  openPerson.mockResolvedValue({
    matrixUserIds: [ME],
    session: { kind: 'ok', matrixUserId: ME, session: mine },
  });
  people.mockResolvedValue(
    new Map([
      [ME, { name: 'Ivy', surname: 'Me', nickname: null, slug: 'ivy' }],
      [ANA, { name: 'Ana', surname: 'Example', nickname: null, slug: 'ana' }],
      [BO, { name: 'Bo', surname: null, nickname: null, slug: 'bo' }],
    ]),
  );
  bindings.mockImplementation(async ({ roomId }: { roomId: string }) =>
    roomId === UNTYPED_SIGNAL ? { ...NONE, signalIds: [91] } : NONE,
  );
  inbox.mockResolvedValue(EMPTY_INBOX);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('listChatMessages', () => {
  it('defaults to the last 24 hours across visible chats, newest first', async () => {
    const r = await run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.items.map((m) => m.id)).toEqual(['$fresh', '$g1']);
    expect(r.data.items.map((m) => m.kind)).toEqual(['dm', 'group']);
    expect(r.data.items[0]?.authorName).toBe('Ana Example');
    expect(r.data.items[0]?.text).toBe('hello');
    expect(r.data.items[1]?.isMine).toBe(true);
    expect(r.data.items.some((m) => m.id === '$old')).toBe(false);
    expect(r.data.items.some((m) => m.roomId === SIGNAL)).toBe(false);
    expect(r.data.items.some((m) => m.roomId === ARCHIVED)).toBe(false);
    expect(JSON.stringify(r.data.items.map((m) => m.text))).not.toContain(ME);
    expect(mine.join).not.toHaveBeenCalled();
    expect(mine.messages).not.toHaveBeenCalledWith(SIGNAL, expect.anything());
    expect(inbox).toHaveBeenCalledWith(
      expect.objectContaining({ strictMemberSpaces: true }),
    );
  });

  it('filters with since, lookbackHours, and their intersection', async () => {
    const since = new Date(NOW - 90 * 60 * 1000);
    const bySince = await run({ since });
    expect(bySince.ok).toBe(true);
    if (!bySince.ok) return;
    expect(bySince.data.items.map((m) => m.id)).toEqual(['$fresh']);

    const lastHour = await run({ lookbackHours: 1 });
    expect(lastHour.ok).toBe(true);
    if (!lastHour.ok) return;
    expect(lastHour.data.items.map((m) => m.id)).toEqual(['$fresh']);

    const intersection = await run({
      since: new Date(NOW - 3 * HOUR),
      lookbackHours: 1,
    });
    expect(intersection.ok).toBe(true);
    if (!intersection.ok) return;
    expect(intersection.data.items.map((m) => m.id)).toEqual(['$fresh']);
    expect(Date.parse(intersection.data.since)).toBe(NOW - HOUR);
  });

  it('pages newest-first and keeps a named archived chat in scope', async () => {
    const page = await run({ pageSize: 1 });
    expect(page.ok).toBe(true);
    if (!page.ok) return;
    expect(page.data.items.map((m) => m.id)).toEqual(['$fresh']);
    expect(page.data.nextAfter).toEqual({
      sentAtMs: NOW - HOUR,
      messageId: '$fresh',
      roomId: DM,
      sinceMs: NOW - 24 * HOUR,
      untilMs: NOW,
      perRoom: 250,
    });
    const next = await run({ pageSize: 1, after: page.data.nextAfter });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.data.items.map((m) => m.id)).toEqual(['$g1']);

    const archived = await run({ roomId: ARCHIVED });
    expect(archived.ok).toBe(true);
    if (!archived.ok) return;
    expect(archived.data.items.map((m) => m.id)).toEqual(['$a1']);
  });

  it('does not read a chat the person has not joined, or a signal they cannot see in Messages', async () => {
    const missing = await run({ roomId: OUTSIDE });
    expect(missing).toMatchObject({ ok: false, code: 'not_found' });
    expect(mine.messages).not.toHaveBeenCalled();
    const signal = await run({ roomId: SIGNAL });
    expect(signal).toMatchObject({ ok: false, code: 'not_found' });
    expect(mine.messages).not.toHaveBeenCalledWith(SIGNAL, expect.anything());
  });

  it('reads a labeled signal in the Spaces context and keeps time filters', async () => {
    inbox.mockResolvedValue({
      ...EMPTY_INBOX,
      signals: [
        {
          roomId: SIGNAL,
          title: 'Need water',
          type: 'need',
          slug: 'need-water',
          spaceSlug: 'alpha',
          spaceTitle: 'Alpha',
          rootSlug: 'root',
          rootTitle: 'Root',
          logoUrl: null,
          notified: true,
        },
      ],
    });
    const r = await run({ context: 'spaces' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.items.map((m) => m.id)).toEqual(['$s1']);
    expect(r.data.items[0]?.kind).toBe('signal');
    expect(r.data.items[0]?.place.context).toBe('spaces');
    expect(r.data.items[0]?.place.signalSlug).toBe('need-water');

    const named = await run({ roomId: SIGNAL });
    expect(named.ok).toBe(true);
    if (!named.ok) return;
    expect(named.data.items.map((m) => m.id)).toEqual(['$s1']);

    const lastHour = await run({ context: 'spaces', lookbackHours: 1 });
    expect(lastHour.ok).toBe(true);
    if (!lastHour.ok) return;
    expect(lastHour.data.items.map((m) => m.id)).toEqual(['$s1']);
  });

  it('uses a per-room floor so a large inbox still scans each chat', async () => {
    const many = Array.from({ length: 200 }, (_, i) => `!n${i}:matrix.example`);
    mine.joinedRooms.mockResolvedValue(many);
    mine.roomType.mockResolvedValue(HYPHA_ROOM_TYPES.network);
    mine.messages.mockImplementation(async (roomId: string) => {
      if (roomId !== many[0]) return { chunk: [], end: null };
      return {
        chunk: [
          message('$n1', 'one', NOW - HOUR, ANA),
          message('$n2', 'two', NOW - 2 * HOUR, ANA),
          message('$n3', 'three', NOW - 3 * HOUR, ANA),
        ],
        end: null,
      };
    });
    const r = await run({ pageSize: 1 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.items.map((m) => m.id)).toEqual(['$n1']);
    expect(r.data.nextAfter?.perRoom).toBe(50);
    const rest = await run({ pageSize: 3, after: r.data.nextAfter });
    expect(rest.ok).toBe(true);
    if (!rest.ok) return;
    expect(rest.data.items.map((m) => m.id)).toEqual(['$n2', '$n3']);
  });

  it('refuses a person with no chat session before any room is listed', async () => {
    openPerson.mockResolvedValue({
      matrixUserIds: [],
      session: { kind: 'not_linked', why: 'session_failed' },
    });
    const r = await run();
    expect(r).toMatchObject({
      ok: false,
      field: 'not_linked',
      reason: 'session_failed',
    });
    expect(mine.joinedRooms).not.toHaveBeenCalled();
  });

  it('skips an untyped bound Signal room with 3+ humans, and keeps a genuine untyped group', async () => {
    mine.joinedRooms.mockResolvedValue([UNTYPED_SIGNAL, UNTYPED_GROUP]);
    mine.messages.mockImplementation(async (roomId: string) => {
      if (roomId === UNTYPED_GROUP) {
        return {
          chunk: [message('$ug1', 'friends hi', NOW - HOUR, BO)],
          end: null,
        };
      }
      return {
        chunk: [message('$us1', 'signal leftover', NOW - HOUR, ANA)],
        end: null,
      };
    });
    const r = await run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.items.map((m) => m.id)).toEqual(['$ug1']);
    expect(r.data.items[0]?.kind).toBe('group');
    expect(mine.messages).not.toHaveBeenCalledWith(
      UNTYPED_SIGNAL,
      expect.anything(),
    );
    expect(mine.joinedMembers).not.toHaveBeenCalledWith(UNTYPED_SIGNAL);
    expect(bindings).toHaveBeenCalledWith({ roomId: UNTYPED_SIGNAL });
  });

  it('keeps the first page window when now moves on a continuation', async () => {
    const edge = NOW - 23.5 * HOUR;
    mine.joinedRooms.mockResolvedValue([DM]);
    mine.messages.mockImplementation(async () => ({
      chunk: [
        message('$fresh', 'hello', NOW - HOUR, ANA),
        message('$edge', 'near the floor', edge, ME),
      ],
      end: null,
    }));
    let now = NOW;
    const runAt = (input: Record<string, unknown> = {}) =>
      listChatMessages(
        { pageSize: 1, ...input } as never,
        { actor: caller, channelId: TEST_CHANNEL_ID },
        { environment: 'production', now: () => now },
      );
    const first = await runAt();
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.items.map((m) => m.id)).toEqual(['$fresh']);
    expect(first.data.nextAfter).toMatchObject({
      sinceMs: NOW - 24 * HOUR,
      untilMs: NOW,
    });
    now = NOW + HOUR;
    const next = await runAt({ after: first.data.nextAfter });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.data.items.map((m) => m.id)).toEqual(['$edge']);
    expect(next.data.since).toBe(first.data.since);
    expect(next.data.until).toBe(first.data.until);
  });

  it('continues past a redacted cursor message when older messages remain', async () => {
    const first = await run({ pageSize: 1 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.items.map((m) => m.id)).toEqual(['$fresh']);
    mine.messages.mockImplementation(async (roomId: string) => {
      if (roomId === DM) {
        return {
          chunk: [
            message('$fresh', 'hello', NOW - HOUR, ANA, {
              unsigned: { redacted_because: {} },
            }),
          ],
          end: null,
        };
      }
      if (roomId === GROUP) {
        return {
          chunk: [message('$g1', 'group hi', NOW - 2 * HOUR, ME)],
          end: null,
        };
      }
      return { chunk: [], end: null };
    });
    const next = await run({ pageSize: 1, after: first.data.nextAfter });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.data.items.map((m) => m.id)).toEqual(['$g1']);
    expect(next.data.items[0]?.text).toBe('group hi');
  });

  it('keeps the first-page per-room budget when more chats appear later', async () => {
    const extras = Array.from(
      { length: MESSAGES_ROOM_CAP - 1 },
      (_, i) => `!g${i}:matrix.example`,
    );
    mine.joinedRooms.mockResolvedValue([DM]);
    mine.messages.mockImplementation(async (roomId: string) => {
      if (roomId !== DM) return { chunk: [], end: null };
      return {
        chunk: [
          message('$m1', 'one', NOW - HOUR, ANA),
          message('$m2', 'two', NOW - 2 * HOUR, ANA),
          message('$m3', 'three', NOW - 3 * HOUR, ANA),
          message('$m4', 'four', NOW - 4 * HOUR, ANA),
        ],
        end: null,
      };
    });
    const first = await run({ pageSize: 1 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.items.map((m) => m.id)).toEqual(['$m1']);
    expect(first.data.nextAfter?.perRoom).toBe(500);

    mine.joinedRooms.mockResolvedValue([DM, ...extras]);
    mine.roomType.mockImplementation(async (roomId: string) =>
      roomId === DM ? HYPHA_ROOM_TYPES.dm : HYPHA_ROOM_TYPES.group,
    );
    mine.joinedMembers.mockResolvedValue([
      { userId: ME, displayName: 'Me' },
      { userId: ANA, displayName: 'Ana' },
      { userId: BO, displayName: 'Bo' },
    ]);
    const next = await run({ pageSize: 3, after: first.data.nextAfter });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.data.items.map((m) => m.id)).toEqual(['$m2', '$m3', '$m4']);
  });

  it('clamps a future until to asOf and keeps a past until', async () => {
    const future = await run({ until: new Date(NOW + HOUR) });
    expect(future.ok).toBe(true);
    if (!future.ok) return;
    expect(future.data.until).toBe(future.data.asOf);
    expect(Date.parse(future.data.until)).toBe(NOW);

    const pastUntil = new Date(NOW - 90 * 60 * 1000);
    const past = await run({ until: pastUntil });
    expect(past.ok).toBe(true);
    if (!past.ok) return;
    expect(Date.parse(past.data.until)).toBe(pastUntil.getTime());
    expect(past.data.items.map((m) => m.id)).toEqual(['$g1']);
  });

  it('fails closed when inbox labels cannot be read', async () => {
    inbox.mockRejectedValue(new Error('labels down'));
    const r = await run();
    expect(r).toMatchObject({ ok: false, code: 'access_check_failed' });
    const named = await run({ roomId: DM });
    expect(named).toMatchObject({ ok: false, code: 'access_check_failed' });
  });

  it('does not skip older messages when a busy chat joins between pages', async () => {
    const BUSY = '!busy:matrix.example';
    mine.joinedRooms.mockResolvedValue([DM]);
    mine.messages.mockImplementation(async (roomId: string) => {
      if (roomId === DM) {
        return {
          chunk: [
            message('$m1', 'one', NOW - HOUR, ANA),
            message('$m2', 'two', NOW - 3 * HOUR, ANA),
          ],
          end: null,
        };
      }
      if (roomId === BUSY) {
        const chunk = Array.from({ length: MESSAGES_READ_MAX }, (_, i) =>
          message(`$b${i}`, `busy ${i}`, NOW - 30 * 60 * 1000 - i, ANA),
        );
        return { chunk, end: null };
      }
      return { chunk: [], end: null };
    });
    const first = await run({ pageSize: 1 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.items.map((m) => m.id)).toEqual(['$m1']);

    mine.joinedRooms.mockResolvedValue([BUSY, DM]);
    mine.roomType.mockImplementation(async (roomId: string) =>
      roomId === DM ? HYPHA_ROOM_TYPES.dm : HYPHA_ROOM_TYPES.group,
    );
    mine.joinedMembers.mockResolvedValue([
      { userId: ME, displayName: 'Me' },
      { userId: ANA, displayName: 'Ana' },
      { userId: BO, displayName: 'Bo' },
    ]);
    const next = await run({ pageSize: 1, after: first.data.nextAfter });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.data.items.map((m) => m.id)).toEqual(['$m2']);
  });

  it('hides empty proposal rooms from an unscoped read, and still reads one by chatId', async () => {
    const PROPOSAL = '!proposal:matrix.example';
    mine.joinedRooms.mockResolvedValue([DM, PROPOSAL]);
    mine.roomType.mockImplementation(async (roomId: string) => {
      if (roomId === DM) return HYPHA_ROOM_TYPES.dm;
      if (roomId === PROPOSAL) return HYPHA_ROOM_TYPES.proposal;
      return null;
    });
    inbox.mockResolvedValue({
      ...EMPTY_INBOX,
      proposals: [
        {
          roomId: PROPOSAL,
          title: 'Fund wells',
          slug: 'fund-wells',
          spaceSlug: 'alpha',
          spaceTitle: 'Alpha',
          rootSlug: 'root',
          rootTitle: 'Root',
          logoUrl: null,
        },
      ],
    });
    mine.messages.mockImplementation(async (roomId: string) => {
      if (roomId === DM) {
        return {
          chunk: [message('$fresh', 'hello', NOW - HOUR, ANA)],
          end: null,
        };
      }
      return { chunk: [], end: null };
    });
    const unscoped = await run();
    expect(unscoped.ok).toBe(true);
    if (!unscoped.ok) return;
    expect(unscoped.data.items.map((m) => m.roomId)).toEqual([DM]);
    expect(mine.messages).not.toHaveBeenCalledWith(
      PROPOSAL,
      expect.objectContaining({ limit: 100 }),
    );

    const named = await run({ roomId: PROPOSAL });
    expect(named.ok).toBe(true);
    if (!named.ok) return;
    expect(named.data.items).toEqual([]);
  });

  describe('when Matrix fails for some rooms', () => {
    const ROOM_LOG = '[features] list chat messages room reads failed';
    const limited = () => new MatrixRequestError(429, 'M_LIMIT_EXCEEDED', 0);
    const failReads = (failing: string[], error: () => Error) => {
      const read = mine.messages.getMockImplementation()!;
      mine.messages.mockImplementation(async (roomId: string) => {
        if (failing.includes(roomId)) throw error();
        return read(roomId);
      });
    };

    it.each([
      ['429', limited],
      ['500', () => new MatrixRequestError(500, 'M_UNKNOWN')],
      ['403', () => new MatrixRequestError(403, 'M_FORBIDDEN')],
    ])(
      'keeps the other chats when reading one ends with %s, flagged and logged',
      async (status, error) => {
        failReads([GROUP], error);
        const r = await run();
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.data.items.map((m) => m.id)).toEqual(['$fresh']);
        expect(r.data.truncated).toBe(true);
        expect(vi.mocked(console.error).mock.calls).toEqual([
          [
            ROOM_LOG,
            {
              step: 'read',
              error: 'MatrixRequestError',
              status: Number(status),
              errcode: error().errcode,
              ...(status === '429' ? { retryAfterMs: 0 } : {}),
              rooms: 1,
            },
          ],
        ]);
      },
    );

    it('keeps the other chats when inspecting one fails', async () => {
      const typeOf = mine.roomType.getMockImplementation()!;
      mine.roomType.mockImplementation(async (roomId: string) => {
        if (roomId === GROUP) throw new MatrixRequestError(500, null);
        return typeOf(roomId);
      });
      const r = await run();
      expect(r).toMatchObject({ ok: true, data: { truncated: true } });
      if (!r.ok) return;
      expect(r.data.items.map((m) => m.id)).toEqual(['$fresh']);
      expect(console.error).toHaveBeenCalledWith(
        ROOM_LOG,
        expect.objectContaining({ step: 'inspect', status: 500, rooms: 1 }),
      );
    });

    it('is an error when every chat fails to inspect or to read', async () => {
      failReads([DM, GROUP], limited);
      expect(await run()).toMatchObject({
        ok: false,
        code: 'access_check_failed',
      });
      expect(console.error).toHaveBeenLastCalledWith(
        '[features] list chat messages failed',
        {
          step: 'read',
          error: 'MatrixRequestError',
          status: 429,
          errcode: 'M_LIMIT_EXCEEDED',
          retryAfterMs: 0,
        },
      );
      mine.roomType.mockRejectedValue(new MatrixRequestError(500, null));
      expect(await run()).toMatchObject({
        ok: false,
        code: 'access_check_failed',
      });
      expect(console.error).toHaveBeenLastCalledWith(
        '[features] list chat messages failed',
        expect.objectContaining({ step: 'inspect', status: 500 }),
      );
    });

    it('a named chat that cannot be read or inspected is an error, never empty or not found', async () => {
      failReads([DM], limited);
      expect(await run({ roomId: DM })).toMatchObject({
        ok: false,
        code: 'access_check_failed',
      });
      mine.roomType.mockRejectedValue(new MatrixRequestError(500, null));
      expect(await run({ roomId: DM })).toMatchObject({
        ok: false,
        code: 'access_check_failed',
      });
    });

    it('retries a rate-limited read of a named chat', async () => {
      mine.messages.mockRejectedValueOnce(limited());
      const r = await run({ roomId: DM });
      expect(r).toMatchObject({ ok: true, data: { truncated: false } });
      if (!r.ok) return;
      expect(r.data.items.map((m) => m.id)).toEqual(['$fresh']);
      expect(mine.messages).toHaveBeenCalledTimes(2);
    });
  });
});
