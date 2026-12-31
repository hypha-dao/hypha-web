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

import { listChats } from '../list-chats';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import { MatrixRequestError } from '../../matrix/server/room-session';
import { EMPTY_INBOX } from '../messages/inbox';
import { MESSAGES_ROOM_CAP } from '../messages/inspect';

const TEST_CHANNEL_ID = 'test-channel';
const ME = '@prod_privy_did_privy_me:matrix.example';
const ANA = '@prod_privy_did_privy_ana:matrix.example';
const BO = '@prod_privy_did_privy_bo:matrix.example';
const BOT = '@hypha_bot_prod:matrix.hypha.earth';
const DM = '!dm:matrix.example';
const GROUP = '!group:matrix.example';
const SIGNAL = '!signal:matrix.example';
const ARCHIVED = '!archived:matrix.example';
const UNTYPED = '!untyped:matrix.example';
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

const session = (over: Record<string, unknown> = {}) => ({
  // No room answered: each one is then read on its own.
  syncRooms: vi.fn(async () => new Map<string, unknown>()),
  whoAmI: vi.fn(),
  joinedRooms: vi.fn(async () => [
    DM,
    GROUP,
    SIGNAL,
    ARCHIVED,
    UNTYPED,
    UNTYPED_GROUP,
    UNTYPED_SIGNAL,
  ]),
  joinedMembers: vi.fn(async (roomId: string) => {
    if (roomId === DM) {
      return [
        { userId: ME, displayName: 'Me' },
        { userId: ANA, displayName: 'Ana' },
      ];
    }
    if (
      roomId === GROUP ||
      roomId === ARCHIVED ||
      roomId === UNTYPED_GROUP ||
      roomId === UNTYPED_SIGNAL
    ) {
      return [
        { userId: ME, displayName: 'Me' },
        { userId: ANA, displayName: 'Ana' },
        { userId: BO, displayName: 'Bo' },
        { userId: BOT, displayName: 'Hypha' },
      ];
    }
    if (roomId === UNTYPED) {
      return [
        { userId: ME, displayName: 'Me' },
        { userId: ANA, displayName: 'Ana' },
      ];
    }
    return [
      { userId: ME, displayName: 'Me' },
      { userId: ANA, displayName: 'Ana' },
      { userId: BOT, displayName: 'Hypha' },
    ];
  }),
  roomType: vi.fn(async (roomId: string): Promise<string | null> => {
    if (roomId === DM) return HYPHA_ROOM_TYPES.dm;
    if (roomId === GROUP || roomId === ARCHIVED) return HYPHA_ROOM_TYPES.group;
    if (roomId === SIGNAL) return HYPHA_ROOM_TYPES.signal;
    return null;
  }),
  state: vi.fn(
    async (
      roomId: string,
      type: string,
    ): Promise<Record<string, unknown> | null> => {
      if (type === 'io.hypha.room.archived') {
        return roomId === ARCHIVED ? { archived: true } : null;
      }
      if (type === 'm.room.name') {
        if (roomId === GROUP) return { name: ' Water ' };
        if (roomId === UNTYPED_GROUP) return { name: 'Friends' };
        if (roomId === UNTYPED_SIGNAL) return { name: 'Signal leftovers' };
        return null;
      }
      return null;
    },
  ),
  membership: vi.fn(),
  messages: vi.fn(async (_roomId?: string) => ({
    chunk: [] as unknown[],
    end: null as string | null,
  })),
  send: vi.fn(),
  invite: vi.fn(),
  join: vi.fn(),
  joinAs: vi.fn(),
  ...over,
});

const NOW = Date.parse('2026-01-01T00:00:00.000Z');
let mine: ReturnType<typeof session>;
const run = (input: Record<string, unknown> = {}, c: unknown = caller) =>
  listChats(
    { paging: { offset: 0, limit: 20 }, ...input } as never,
    { actor: c as never, channelId: TEST_CHANNEL_ID },
    { environment: 'production' },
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

describe('listChats', () => {
  it('lists joined DMs and groups with people, and skips other rooms and archived groups', async () => {
    const r = await run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.items.map((c) => c.kind).sort()).toEqual([
      'dm',
      'group',
      'group',
    ]);
    const dm = r.data.items.find((c) => c.kind === 'dm');
    const group = r.data.items.find((c) => c.roomId === GROUP);
    expect(dm?.roomId).toBe(DM);
    expect(dm?.title).toBe('Ana Example');
    expect(dm?.people.map((p) => ({ handle: p.handle, isMe: p.isMe }))).toEqual(
      [
        { handle: 'ivy', isMe: true },
        { handle: 'ana', isMe: false },
      ],
    );
    expect(group?.title).toBe('Water');
    expect(group?.kind).toBe('group');
    expect(group?.memberCount).toBe(3);
    expect(inbox).toHaveBeenCalledWith(
      expect.objectContaining({ strictMemberSpaces: true }),
    );
    expect(r.data.items.some((c) => c.roomId === SIGNAL)).toBe(false);
    expect(r.data.items.some((c) => c.roomId === ARCHIVED)).toBe(false);
    expect(r.data.items.some((c) => c.roomId === UNTYPED)).toBe(false);
    expect(r.data.items.some((c) => c.roomId === UNTYPED_GROUP)).toBe(true);
    expect(r.data.items.some((c) => c.roomId === UNTYPED_SIGNAL)).toBe(false);
    expect(JSON.stringify(r.data)).not.toContain(ME);
    expect(mine.join).not.toHaveBeenCalled();
    expect(mine.send).not.toHaveBeenCalled();
  });

  it('pages by offset and can keep only DMs', async () => {
    const first = await run({ paging: { offset: 0, limit: 1 } });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.items).toHaveLength(1);
    expect(first.data.total).toBe(3);
    const dms = await run({ kind: 'dm' });
    expect(dms.ok).toBe(true);
    if (!dms.ok) return;
    expect(dms.data.items).toHaveLength(1);
    expect(dms.data.items[0]?.kind).toBe('dm');
  });

  it('refuses a guest and a person with no chat session', async () => {
    const guest = await run({}, { kind: 'guest' });
    expect(guest).toMatchObject({ ok: false, code: 'unauthenticated' });
    openPerson.mockResolvedValue({
      matrixUserIds: [],
      session: { kind: 'not_linked', why: 'no_account' },
    });
    const unlinked = await run();
    expect(unlinked).toMatchObject({
      ok: false,
      code: 'discussion_unavailable',
      field: 'not_linked',
      reason: 'no_account',
    });
    expect(people).not.toHaveBeenCalled();
  });

  it('skips a room the session cannot see, and never reads rooms outside joined_rooms', async () => {
    mine.joinedRooms.mockResolvedValue([DM]);
    mine.roomType.mockImplementation(async () => {
      throw new MatrixRequestError(403, 'M_FORBIDDEN');
    });
    const r = await run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.items).toEqual([]);
    expect(mine.joinedMembers).not.toHaveBeenCalledWith(GROUP);
  });

  it('skips an untyped bound Signal room with 3+ humans, and keeps a genuine untyped group', async () => {
    const r = await run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.items.some((c) => c.roomId === UNTYPED_SIGNAL)).toBe(false);
    const group = r.data.items.find((c) => c.roomId === UNTYPED_GROUP);
    expect(group?.kind).toBe('group');
    expect(group?.memberCount).toBe(3);
    expect(bindings).toHaveBeenCalledWith({ roomId: UNTYPED_SIGNAL });
    expect(mine.joinedMembers).not.toHaveBeenCalledWith(UNTYPED_SIGNAL);
  });

  it('pages by roomId when titles compare equal under localeCompare', async () => {
    const nfc = 'Café';
    const nfd = 'Cafe\u0301';
    expect(nfc.toLocaleLowerCase('en')).not.toBe(nfd.toLocaleLowerCase('en'));
    expect(
      nfc
        .toLocaleLowerCase('en')
        .localeCompare(nfd.toLocaleLowerCase('en'), 'en'),
    ).toBe(0);
    mine.joinedRooms.mockResolvedValue([
      '!z:matrix.example',
      '!a:matrix.example',
    ]);
    mine.roomType.mockResolvedValue(HYPHA_ROOM_TYPES.group);
    mine.joinedMembers.mockResolvedValue([
      { userId: ME, displayName: 'Me' },
      { userId: ANA, displayName: 'Ana' },
      { userId: BO, displayName: 'Bo' },
    ]);
    mine.state.mockImplementation(async (roomId: string, type: string) => {
      if (type === 'm.room.name') {
        return { name: roomId.startsWith('!z') ? nfd : nfc };
      }
      return null;
    });
    const first = await run({ paging: { offset: 0, limit: 1 } });
    const second = await run({ paging: { offset: 1, limit: 1 } });
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.data.items.map((c) => c.roomId)).toEqual([
      '!a:matrix.example',
    ]);
    expect(second.data.items.map((c) => c.roomId)).toEqual([
      '!z:matrix.example',
    ]);
  });

  it('lists Spaces, Ecosystems and Network rooms the Messages inbox would show', async () => {
    const SPACE = '!space:matrix.example';
    const QUEST_TASK = '!task:matrix.example';
    const NETWORK = '!network:matrix.example';
    const ECO = '!eco:matrix.example';
    const HOUR = 60 * 60 * 1000;
    mine.joinedRooms.mockResolvedValue([
      DM,
      SPACE,
      SIGNAL,
      QUEST_TASK,
      NETWORK,
      ECO,
    ]);
    mine.roomType.mockImplementation(async (roomId: string) => {
      if (roomId === DM) return HYPHA_ROOM_TYPES.dm;
      if (roomId === SPACE) return HYPHA_ROOM_TYPES.space;
      if (roomId === SIGNAL) return HYPHA_ROOM_TYPES.signal;
      if (roomId === QUEST_TASK) return HYPHA_ROOM_TYPES.questTask;
      if (roomId === NETWORK) return HYPHA_ROOM_TYPES.network;
      if (roomId === ECO) return HYPHA_ROOM_TYPES.ecosystem;
      return null;
    });
    mine.messages.mockImplementation(async (roomId: string) => {
      if (roomId === SPACE || roomId === ECO) {
        return {
          chunk: [{ origin_server_ts: Date.now() - HOUR }],
          end: null,
        };
      }
      return { chunk: [], end: null };
    });
    mine.state.mockImplementation(async (roomId: string, type: string) => {
      if (type === 'm.room.canonical_alias' && roomId === ECO) {
        return { alias: '#hypha-ecosystem-root:matrix.example' };
      }
      if (type === 'm.room.name') {
        if (roomId === SPACE) return { name: 'Alpha' };
        if (roomId === NETWORK) return { name: 'Network' };
        return null;
      }
      return null;
    });
    inbox.mockResolvedValue({
      ...EMPTY_INBOX,
      spaces: [
        {
          id: 1,
          slug: 'alpha',
          title: 'Alpha',
          parentId: null,
          chatRoomId: SPACE,
          logoUrl: null,
          web3SpaceId: 101,
          rootSlug: 'root',
          rootTitle: 'Root',
        },
      ],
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
    const r = await run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const ids = r.data.items.map((c) => c.roomId);
    expect(ids).toContain(DM);
    expect(ids).toContain(SPACE);
    expect(ids).toContain(SIGNAL);
    expect(ids).toContain(NETWORK);
    expect(ids).toContain(ECO);
    expect(ids).not.toContain(QUEST_TASK);
    expect(r.data.items.find((c) => c.roomId === SIGNAL)?.place).toMatchObject({
      context: 'spaces',
      signalSlug: 'need-water',
      spaceSlug: 'alpha',
    });
    expect(r.data.items.find((c) => c.roomId === NETWORK)?.kind).toBe(
      'network',
    );
    expect(r.data.items.find((c) => c.roomId === ECO)?.place.context).toBe(
      'ecosystem',
    );
    expect(r.data.items.find((c) => c.roomId === ECO)?.title).toBe('Root');
    expect(
      r.data.items.find((c) => c.roomId === ECO)?.place.ecosystemTitle,
    ).toBe('Root');

    const spacesOnly = await run({ context: 'spaces' });
    expect(spacesOnly.ok).toBe(true);
    if (!spacesOnly.ok) return;
    expect(spacesOnly.data.items.map((c) => c.kind).sort()).toEqual([
      'signal',
      'space',
    ]);

    const directOnly = await run({ context: 'direct' });
    expect(directOnly.ok).toBe(true);
    if (!directOnly.ok) return;
    expect(directOnly.data.items.map((c) => c.kind)).toEqual(['dm']);
  });

  it('lists an unjoined quest the inbox would show, and inspects 500 joined rooms', async () => {
    const extras = Array.from(
      { length: MESSAGES_ROOM_CAP },
      (_, i) => `!x${i}:matrix.example`,
    );
    mine.joinedRooms.mockResolvedValue([...extras, '!overflow:matrix.example']);
    mine.roomType.mockResolvedValue(HYPHA_ROOM_TYPES.dm);
    inbox.mockResolvedValue({
      ...EMPTY_INBOX,
      quests: [
        {
          roomId: '!quest:matrix.example',
          title: 'Plant trees',
          slug: 'plant-trees',
          spaceSlug: 'alpha',
          spaceTitle: 'Alpha',
          rootSlug: 'root',
          rootTitle: 'Root',
          logoUrl: null,
        },
      ],
    });
    const r = await run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.truncated).toBe(true);
    expect(mine.roomType).not.toHaveBeenCalledWith('!overflow:matrix.example');
    const quests = await run({
      kind: 'quest',
      paging: { offset: 0, limit: 20 },
    });
    expect(quests.ok).toBe(true);
    if (!quests.ok) return;
    expect(quests.data.items).toHaveLength(1);
    expect(quests.data.items[0]?.title).toBe('Plant trees');
    expect(quests.data.items[0]?.place.questSlug).toBe('plant-trees');
  });

  it('fails closed when inbox labels cannot be read', async () => {
    inbox.mockRejectedValue(new Error('labels down'));
    const r = await run();
    expect(r).toMatchObject({ ok: false, code: 'access_check_failed' });
  });

  it('lists a signal only when assigned, on the team, or mentioned', async () => {
    const labeled = {
      roomId: SIGNAL,
      title: 'Need water',
      type: 'need',
      slug: 'need-water',
      spaceSlug: 'alpha',
      spaceTitle: 'Alpha',
      rootSlug: 'root',
      rootTitle: 'Root',
      logoUrl: null,
      notified: false,
    };
    inbox.mockResolvedValue({ ...EMPTY_INBOX, signals: [labeled] });
    mine.joinedRooms.mockResolvedValue([SIGNAL]);
    mine.messages.mockResolvedValue({ chunk: [], end: null });
    const hidden = await run();
    expect(hidden.ok).toBe(true);
    if (!hidden.ok) return;
    expect(hidden.data.items).toEqual([]);

    mine.messages.mockResolvedValue({
      chunk: [
        {
          type: 'm.room.message',
          origin_server_ts: Date.now(),
          content: {
            msgtype: 'm.text',
            body: 'please look',
            'm.mentions': { user_ids: [ME] },
          },
        },
      ],
      end: null,
    });
    const mentioned = await run();
    expect(mentioned.ok).toBe(true);
    if (!mentioned.ok) return;
    expect(mentioned.data.items.map((c) => c.roomId)).toEqual([SIGNAL]);

    mine.messages.mockResolvedValue({
      chunk: [
        {
          type: 'm.room.message',
          origin_server_ts: Date.now(),
          content: {
            msgtype: 'io.hypha.signal.team.v1',
            body: '[hypha:signal-team] team',
            memberMatrixUserIds: [ME],
            ownerMatrixUserId: ANA,
          },
        },
      ],
      end: null,
    });
    const team = await run();
    expect(team.ok).toBe(true);
    if (!team.ok) return;
    expect(team.data.items.map((c) => c.roomId)).toEqual([SIGNAL]);

    mine.messages.mockResolvedValue({
      chunk: [
        {
          type: 'm.room.message',
          origin_server_ts: 2_000,
          content: {
            msgtype: 'io.hypha.signal.team.v1',
            body: '[hypha:signal-team] team',
            memberMatrixUserIds: [ANA],
            ownerMatrixUserId: ANA,
          },
        },
        {
          type: 'm.room.message',
          origin_server_ts: 1_000,
          content: {
            msgtype: 'io.hypha.signal.team.v1',
            body: '[hypha:signal-team] team',
            memberMatrixUserIds: [ME],
            ownerMatrixUserId: ANA,
          },
        },
      ],
      end: null,
    });
    const removed = await run();
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.data.items).toEqual([]);

    mine.messages.mockResolvedValue({
      chunk: [
        {
          type: 'm.room.message',
          origin_server_ts: 2_000,
          unsigned: { redacted_because: {} },
          content: {
            msgtype: 'io.hypha.signal.team.v1',
            body: '[hypha:signal-team] team',
            memberMatrixUserIds: [ME],
            ownerMatrixUserId: ANA,
          },
        },
        {
          type: 'm.room.message',
          origin_server_ts: 1_000,
          content: {
            msgtype: 'io.hypha.signal.team.v1',
            body: '[hypha:signal-team] team',
            memberMatrixUserIds: [ANA],
            ownerMatrixUserId: ANA,
          },
        },
      ],
      end: null,
    });
    const redacted = await run();
    expect(redacted.ok).toBe(true);
    if (!redacted.ok) return;
    expect(redacted.data.items).toEqual([]);
  });

  it('keeps a proposal whose first history page is empty', async () => {
    const PROPOSAL = '!proposal:matrix.example';
    mine.joinedRooms.mockResolvedValue([PROPOSAL]);
    mine.roomType.mockResolvedValue(HYPHA_ROOM_TYPES.proposal);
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
    mine.messages.mockImplementation(
      async (_roomId: string, opts?: { from?: string }) => {
        if (!opts?.from) {
          return { chunk: [], end: 't1' };
        }
        return {
          chunk: [{ origin_server_ts: Date.now() - 60_000 }],
          end: null,
        };
      },
    );
    const r = await run();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.items.map((c) => c.roomId)).toEqual([PROPOSAL]);
    expect(r.data.items[0]?.title).toBe('Fund wells');
  });

  describe('when Matrix fails for some rooms', () => {
    const SECRET = 'secret-text-sentinel';
    const failFor = (
      failing: string[],
      status: number,
      errcode: string | null,
    ) => {
      const typeOf = mine.roomType.getMockImplementation()!;
      mine.roomType.mockImplementation(async (roomId: string) => {
        if (failing.includes(roomId)) {
          throw new MatrixRequestError(status, errcode, 0);
        }
        return typeOf(roomId);
      });
    };

    it.each([
      [429, 'M_LIMIT_EXCEEDED'],
      [500, 'M_UNKNOWN'],
      [0, null],
    ])(
      'leaves out a room that answers %i, flags the list and logs it',
      async (status, errcode) => {
        failFor([GROUP], status, errcode);
        const r = await run();
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.data.items.map((c) => c.roomId).sort()).toEqual([
          DM,
          UNTYPED_GROUP,
        ]);
        expect(r.data.truncated).toBe(true);
        expect(vi.mocked(console.error).mock.calls).toEqual([
          [
            '[features] list chats room reads failed',
            {
              step: 'inspect',
              error: 'MatrixRequestError',
              status,
              errcode,
              ...(status === 429 ? { retryAfterMs: 0 } : {}),
              rooms: 1,
            },
          ],
        ]);
      },
    );

    it('is not flagged when every room was read', async () => {
      const r = await run();
      expect(r).toMatchObject({
        ok: true,
        data: { truncated: false, asOf: '2026-01-01T00:00:00.000Z' },
      });
      expect(console.error).not.toHaveBeenCalled();
    });

    it('is an error, not an empty list, when every room fails', async () => {
      mine.joinedRooms.mockResolvedValue([DM, GROUP]);
      failFor([DM, GROUP], 429, 'M_LIMIT_EXCEEDED');
      const r = await run();
      expect(r).toMatchObject({ ok: false, code: 'access_check_failed' });
      expect(vi.mocked(console.error).mock.calls).toEqual([
        [
          '[features] list chats room reads failed',
          expect.objectContaining({ step: 'inspect', status: 429, rooms: 2 }),
        ],
        [
          '[features] list chats failed',
          {
            step: 'inspect',
            error: 'MatrixRequestError',
            status: 429,
            errcode: 'M_LIMIT_EXCEEDED',
            retryAfterMs: 0,
          },
        ],
      ]);
    });

    it('fails when the joined rooms cannot be listed, and names the step', async () => {
      mine.joinedRooms.mockRejectedValue(new MatrixRequestError(502, null));
      const r = await run();
      expect(r).toMatchObject({ ok: false, code: 'access_check_failed' });
      expect(console.error).toHaveBeenCalledWith(
        '[features] list chats failed',
        {
          step: 'joined_rooms',
          error: 'MatrixRequestError',
          status: 502,
          errcode: null,
        },
      );
    });

    it('fails the list on a database error in one room, without its text', async () => {
      bindings.mockRejectedValue(new Error(SECRET));
      const r = await run();
      expect(r).toMatchObject({ ok: false, code: 'access_check_failed' });
      expect(vi.mocked(console.error).mock.calls).toEqual([
        [
          '[features] list chats failed',
          { step: 'inspect', error: 'Error', status: null, errcode: null },
        ],
      ]);
    });

    it('retries a rate-limited request and then lists the room', async () => {
      mine.joinedRooms.mockResolvedValue([DM]);
      mine.roomType.mockRejectedValueOnce(
        new MatrixRequestError(429, 'M_LIMIT_EXCEEDED', 0),
      );
      const r = await run();
      expect(r).toMatchObject({ ok: true, data: { truncated: false } });
      if (!r.ok) return;
      expect(r.data.items.map((c) => c.roomId)).toEqual([DM]);
      expect(mine.roomType).toHaveBeenCalledTimes(2);
      expect(console.error).not.toHaveBeenCalled();
    });
  });
});
