import { beforeEach, describe, expect, it, vi } from 'vitest';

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
vi.mock('../../data-access/signal-discussions', () => ({
  selectMatrixAccountPeople: (_r: unknown, ...a: unknown[]) => people(...a),
  findRoomBindings: (_r: unknown, ...a: unknown[]) => bindings(...a),
}));

import { listChats } from '../list-chats';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import { MatrixRequestError } from '../../matrix/server/room-session';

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
  roomType: vi.fn(async (roomId: string) => {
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
      if (roomId === GROUP) return { name: ' Water ' };
      if (roomId === UNTYPED_GROUP) return { name: 'Friends' };
      if (roomId === UNTYPED_SIGNAL) return { name: 'Signal leftovers' };
      return null;
    }
    return null;
  }),
  membership: vi.fn(),
  messages: vi.fn(),
  send: vi.fn(),
  invite: vi.fn(),
  join: vi.fn(),
  joinAs: vi.fn(),
  ...over,
});

let mine: ReturnType<typeof session>;
const run = (input: Record<string, unknown> = {}, c: unknown = caller) =>
  listChats(
    { paging: { offset: 0, limit: 20 }, ...input } as never,
    { actor: c as never, channelId: TEST_CHANNEL_ID },
    { environment: 'production' },
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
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
});
