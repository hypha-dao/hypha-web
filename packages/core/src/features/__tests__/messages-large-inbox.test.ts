import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const openPerson = vi.fn();
vi.mock('../../data-access/person-matrix', async () => ({
  MatrixRequestError: (await import('../../matrix/server/room-session'))
    .MatrixRequestError,
  openPersonMatrix: (_r: unknown, ...a: unknown[]) => openPerson(...a),
}));
const people = vi.fn();
const bindings = vi.fn();
const boundRooms = vi.fn();
const inbox = vi.fn();
vi.mock('../../data-access/signal-discussions', () => ({
  selectMatrixAccountPeople: (_r: unknown, ...a: unknown[]) => people(...a),
  findRoomBindings: (_r: unknown, ...a: unknown[]) => bindings(...a),
  findBoundRoomIds: (_r: unknown, ...a: unknown[]) => boundRooms(...a),
}));
vi.mock('../../data-access/message-inbox', () => ({
  getMessageInboxContext: (_r: unknown, ...a: unknown[]) => inbox(...a),
}));

import { listChatMessages } from '../list-chat-messages';
import { listChats } from '../list-chats';
import { GROUP_ROOM_ARCHIVED_STATE } from '../../matrix/group-room';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';
import { createRoomSession } from '../../matrix/server/room-session';
import { EMPTY_INBOX } from '../messages/inbox';

/**
 * The whole path from a tool's feature down to HTTP, against a homeserver that answers as Dendrite
 * does: every request is counted, so a change that goes back to asking room by room fails here.
 */
const NOW = Date.parse('2026-12-30T20:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ME = '@me:hs';
const ANA = '@ana:hs';
const BO = '@bo:hs';
const BOT = '@hypha_bot_prod:matrix.hypha.earth';

type Event = Record<string, unknown>;
type Room = {
  type: string | null;
  members: string[];
  name?: string;
  alias?: string;
  archived?: boolean;
  visibility?: string;
  /** Oldest first. */
  events?: Event[];
};
let rooms: Map<string, Room>;
/** Rooms the homeserver leaves out of `/sync`. */
let unsynced: Set<string>;
let requests: { kind: string; roomId: string | null }[];
/** An answer other than the usual one, per kind of request. */
let refuse: (kind: string, roomId: string | null) => Response | null;

const say = (id: string, ts: number, over: Event = {}): Event => ({
  type: 'm.room.message',
  event_id: id,
  sender: ANA,
  origin_server_ts: ts,
  content: { msgtype: 'm.text', body: `text of ${id}` },
  ...over,
});
/** `n` messages, the last at `lastTs`, a minute apart. */
const history = (id: string, n: number, lastTs: number): Event[] =>
  Array.from({ length: n }, (_, i) =>
    say(`$${id}-${i}`, lastTs - (n - 1 - i) * 60_000),
  );

const stateOf = (room: Room): Record<string, Event | undefined> => ({
  'm.room.create': room.type ? { type: room.type } : {},
  'm.room.name': room.name ? { name: room.name } : undefined,
  'm.room.canonical_alias': room.alias ? { alias: room.alias } : undefined,
  [GROUP_ROOM_ARCHIVED_STATE]: room.archived ? { archived: true } : undefined,
  'm.room.history_visibility': {
    history_visibility: room.visibility ?? 'shared',
  },
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const homeserver = async (input: unknown): Promise<Response> => {
  const url = new URL(String(input));
  const path = url.pathname.replace('/_matrix/client/v3', '');
  const inRoom = /^\/rooms\/([^/]+)\/([^/]+)(?:\/([^/]+))?/.exec(path);
  const roomId = inRoom ? decodeURIComponent(inRoom[1]!) : null;
  const kind = inRoom ? inRoom[2]! : path.slice(1);
  requests.push({ kind, roomId });
  const refused = refuse(kind, roomId);
  if (refused) return refused;
  if (kind === 'joined_rooms') return json({ joined_rooms: [...rooms.keys()] });
  if (kind === 'sync') {
    const filter = JSON.parse(url.searchParams.get('filter')!);
    const limit = filter.room.timeline.limit as number;
    const types = filter.room.state.types as string[];
    const join: Event = {};
    for (const [id, room] of rooms) {
      if (unsynced.has(id)) continue;
      const events = room.events ?? [];
      join[id] = {
        state: {
          events: Object.entries(stateOf(room))
            .filter(([type, content]) => content && types.includes(type))
            .map(([type, content]) => ({ type, state_key: '', content })),
        },
        // Dendrite names nobody in a room that has a name, as every room Hypha creates.
        summary: {
          ...(room.name
            ? {}
            : { 'm.heroes': room.members.filter((m) => m !== ME).slice(0, 5) }),
          'm.joined_member_count': room.members.length,
          'm.invited_member_count': 0,
        },
        timeline: {
          events: events.slice(-limit),
          limited: events.length > limit,
        },
      };
    }
    return json({ next_batch: 's1', rooms: { join } });
  }
  const room = rooms.get(roomId!)!;
  if (kind === 'joined_members') {
    return json({
      joined: Object.fromEntries(room.members.map((id) => [id, {}])),
    });
  }
  if (kind === 'state') {
    const content = stateOf(room)[decodeURIComponent(inRoom![3]!)];
    return content ? json(content) : json({ errcode: 'M_NOT_FOUND' }, 404);
  }
  if (kind === 'messages') {
    const newestFirst = [...(room.events ?? [])].reverse();
    const from = Number(url.searchParams.get('from') ?? 0);
    const to = from + Number(url.searchParams.get('limit'));
    return json({
      chunk: newestFirst.slice(from, to),
      ...(to < newestFirst.length ? { end: String(to) } : {}),
    });
  }
  throw new Error(`unexpected request: ${kind}`);
};

const count = (kind: string) => requests.filter((r) => r.kind === kind).length;
const askedAbout = (roomId: string) =>
  requests.filter((r) => r.roomId === roomId);

const label = (roomId: string, over: Record<string, unknown> = {}) => ({
  roomId,
  title: `Title ${roomId}`,
  type: 'need',
  slug: 'some-slug',
  spaceSlug: 'alpha',
  spaceTitle: 'Alpha',
  rootSlug: 'alpha',
  rootTitle: 'Alpha',
  logoUrl: null,
  ...over,
});

const DMS = 40;
const GROUPS = 10;
/**
 * 500 rooms as a busy member has them: 40 DMs last in the homeserver's order, 10 groups, and 450
 * rooms of spaces, most of them quiet, closed or not the person's concern.
 */
function largeInbox() {
  const signals: ReturnType<typeof label>[] = [];
  const quests: ReturnType<typeof label>[] = [];
  const crowd = [ME, BOT, ANA, BO];
  for (let i = 0; i < 250; i += 1) {
    const id = `!signal${i}:hs`;
    rooms.set(id, {
      type: HYPHA_ROOM_TYPES.signal,
      name: `Signal ${i}`,
      members: crowd,
      events: history(`s${i}`, 5, NOW - 90 * DAY),
    });
    // 20 are the person's own; the rest are open signals of the space or closed ones.
    if (i < 100) signals.push(label(id, { notified: i < 20 }));
  }
  for (let i = 0; i < 100; i += 1) {
    const id = `!legacy${i}:hs`;
    rooms.set(id, { type: null, name: `Old ${i}`, members: crowd });
  }
  for (let i = 0; i < 100; i += 1) {
    const id = `!quest${i}:hs`;
    rooms.set(id, {
      type: i < 25 ? HYPHA_ROOM_TYPES.quest : HYPHA_ROOM_TYPES.questTask,
      name: `Quest ${i}`,
      members: crowd,
    });
    if (i < 25) quests.push(label(id));
  }
  for (let i = 0; i < GROUPS; i += 1) {
    rooms.set(`!group${i}:hs`, {
      type: HYPHA_ROOM_TYPES.group,
      name: `Group ${i}`,
      members: crowd,
      events: history(`g${i}`, 3, NOW - 60 * DAY),
    });
  }
  for (let i = 0; i < DMS; i += 1) {
    rooms.set(`!dm${i}:hs`, {
      type: HYPHA_ROOM_TYPES.dm,
      name: 'Conversation',
      members: [ME, ANA, BOT],
      events: history(
        `d${i}`,
        200,
        i < 5 ? NOW - (i + 1) * HOUR : NOW - 50 * DAY,
      ),
    });
  }
  inbox.mockResolvedValue({ ...EMPTY_INBOX, signals, quests });
  boundRooms.mockImplementation(
    async ({ roomIds }: { roomIds: string[] }) =>
      new Set(roomIds.filter((id) => id.startsWith('!legacy'))),
  );
  expect(rooms.size).toBe(500);
}

const ctx = {
  actor: {
    kind: 'user',
    person: { id: 7 },
    address: '0x00000000000000000000000000000000000000aa',
    via: { clientId: 'c', scopes: ['spaces:read'], spaceGrants: null },
  },
  channelId: 'test-channel',
} as never;
const deps = { environment: 'production', now: () => NOW };
const chats = async (input: Record<string, unknown> = {}) =>
  listChats({ paging: { offset: 0, limit: 50 }, ...input } as never, ctx, deps);
const messages = async (input: Record<string, unknown> = {}) =>
  listChatMessages(
    { pageSize: 50, since: new Date(NOW - 15 * DAY), ...input } as never,
    ctx,
    deps,
  );
const dataOf = <T>(r: { ok: true; data: T } | { ok: false }): T => {
  if (!r.ok) throw new Error(`failed: ${JSON.stringify(r)}`);
  return r.data;
};

beforeEach(() => {
  vi.clearAllMocks();
  // Only Date: the deadlines use it, and the requests need the real timers.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  rooms = new Map();
  unsynced = new Set();
  requests = [];
  refuse = () => null;
  openPerson.mockResolvedValue({
    matrixUserIds: [ME],
    session: {
      kind: 'ok',
      matrixUserId: ME,
      session: createRoomSession({
        homeserver: 'https://hs.example',
        accessToken: 'token',
        fetchImpl: homeserver as typeof fetch,
      }),
    },
  });
  people.mockResolvedValue(new Map([[ANA, { name: 'Ana', slug: 'ana' }]]));
  bindings.mockResolvedValue({
    signalIds: [],
    sectionIds: [],
    documentIds: [],
    elsewhere: false,
  });
  boundRooms.mockResolvedValue(new Set());
  inbox.mockResolvedValue(EMPTY_INBOX);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('an inbox of 500 rooms', () => {
  beforeEach(largeInbox);

  it('lists every chat with one sync and one member list per direct chat', async () => {
    const data = dataOf(await chats());
    expect(data.total).toBe(DMS + GROUPS + 20 + 25);
    expect(data.truncated).toBe(false);
    expect(count('joined_rooms')).toBe(1);
    expect(count('sync')).toBe(1);
    expect(count('joined_members')).toBe(DMS + GROUPS);
    expect(requests).toHaveLength(2 + DMS + GROUPS);
    // The rate-limited endpoint is not used at all, and the database is asked once.
    expect(count('messages')).toBe(0);
    expect(boundRooms).toHaveBeenCalledTimes(1);
    expect(bindings).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('lists all DMs, and asks about no other room', async () => {
    const data = dataOf(await chats({ context: 'direct', kind: 'dm' }));
    expect(data.items).toHaveLength(DMS);
    expect(data.items.every((c) => c.kind === 'dm')).toBe(true);
    expect(data.items[0]?.title).toBe('Ana');
    expect(data.truncated).toBe(false);
    expect(requests).toHaveLength(2 + DMS);
    const asked = requests.flatMap((r) => (r.roomId ? [r.roomId] : []));
    expect(asked.every((roomId) => roomId.startsWith('!dm'))).toBe(true);
    expect(boundRooms).not.toHaveBeenCalled();
  });

  it('lists the chats of spaces with no request per room', async () => {
    const data = dataOf(await chats({ context: 'spaces' }));
    expect(data.total).toBe(20 + 25);
    expect(requests).toHaveLength(2);
  });

  it.each([{}, { context: 'direct' }])(
    'reads two weeks of messages, asking only about the chats that had any: %j',
    async (input) => {
      const data = dataOf(await messages(input));
      const active = Array.from({ length: 5 }, (_, i) => `!dm${i}:hs`);
      expect(new Set(data.items.map((m) => m.roomId))).toEqual(
        new Set(active.slice(0, 1)),
      );
      expect(data.items[0]).toMatchObject({ id: '$d0-199', title: 'Ana' });
      // The budget of 500 is split over the five active chats, not over all of them.
      expect(data.nextAfter?.perRoom).toBe(100);
      expect(count('sync')).toBe(1);
      expect(requests.length).toBeLessThanOrEqual(2 + 5 * 3);
      const asked = requests.flatMap((r) => (r.roomId ? [r.roomId] : []));
      expect(asked.every((roomId) => active.includes(roomId))).toBe(true);
    },
  );

  it('still finds the DMs room by room when the sync fails', async () => {
    refuse = (kind) => (kind === 'sync' ? json({}, 502) : null);
    const data = dataOf(await chats({ context: 'direct', kind: 'dm' }));
    expect(data.items).toHaveLength(DMS);
    // The database already says that the labelled rooms are not direct chats.
    expect(askedAbout('!signal0:hs')).toEqual([]);
    expect(askedAbout('!quest0:hs')).toEqual([]);
    expect(console.error).toHaveBeenCalledWith(
      '[features] list chats room reads failed',
      { step: 'sync', error: 'MatrixRequestError', status: 502, errcode: null },
    );
  });

  it('covers the most recently active rooms when there are more than one read covers', async () => {
    const quiet = [...rooms];
    rooms = new Map();
    for (let i = 0; i < 30; i += 1) {
      rooms.set(`!net${i}:hs`, {
        type: HYPHA_ROOM_TYPES.network,
        members: [ME],
      });
    }
    for (const [id, room] of quiet) rooms.set(id, room);
    const all = dataOf(await chats());
    // Quest tasks are never listed, so they do not count towards the cap.
    expect(all.truncated).toBe(false);
    expect(all.total).toBe(30 + DMS + GROUPS + 20 + 25);
    for (let i = 0; i < 100; i += 1) {
      rooms.set(`!more${i}:hs`, {
        type: HYPHA_ROOM_TYPES.network,
        members: [ME],
      });
    }
    rooms.set('!last:hs', {
      type: HYPHA_ROOM_TYPES.network,
      members: [ME],
      events: history('last', 1, NOW),
    });
    const capped = dataOf(await chats({ paging: { offset: 0, limit: 50 } }));
    expect(capped.truncated).toBe(true);
    const labelled = inbox.mock.lastCall![0].joinedRoomIds as string[];
    expect(labelled).toHaveLength(500);
    expect(labelled[0]).toBe('!last:hs');
    expect(labelled).toContain('!dm39:hs');
  });
});

describe('rooms that could not be read', () => {
  const DM = '!dm:hs';
  const OTHER = '!other:hs';
  beforeEach(() => {
    rooms.set(DM, {
      type: HYPHA_ROOM_TYPES.dm,
      members: [ME, ANA],
      name: 'Conversation',
      events: history('dm', 2, NOW - 40 * DAY),
    });
    rooms.set(OTHER, { type: HYPHA_ROOM_TYPES.network, members: [ME] });
  });
  const dmFails = () => {
    unsynced.add(DM);
    refuse = (_kind, roomId) => (roomId === DM ? json({}, 500) : null);
  };

  it.each([{ kind: 'dm' }, { context: 'direct' }])(
    'are never shown as an empty filtered list: %j',
    async (input) => {
      dmFails();
      const failed = { ok: false, code: 'access_check_failed' };
      expect(await chats(input)).toMatchObject(failed);
      expect(await messages(input)).toMatchObject(failed);
      // Without a filter the rest is still worth returning, flagged.
      expect(dataOf(await chats())).toMatchObject({
        total: 1,
        truncated: true,
      });
    },
  );

  it('are an error although other rooms were read and did not match', async () => {
    dmFails();
    unsynced.add('!untyped:hs');
    rooms.set('!untyped:hs', { type: null, members: [ME, ANA] });
    expect(await chats({ kind: 'dm' })).toMatchObject({ ok: false });
    expect(await messages({ context: 'direct' })).toMatchObject({ ok: false });
  });

  it('leave an empty window empty when a matching chat was read', async () => {
    dmFails();
    rooms.set('!quiet:hs', {
      type: HYPHA_ROOM_TYPES.dm,
      members: [ME, BO],
      events: history('q', 1, NOW - 40 * DAY),
    });
    expect(dataOf(await messages({ context: 'direct' }))).toMatchObject({
      items: [],
      truncated: true,
    });
  });

  it('are not suspected when nothing matches and nothing failed', async () => {
    rooms.delete(DM);
    expect(dataOf(await chats({ kind: 'dm' }))).toMatchObject({
      items: [],
      truncated: false,
    });
    expect(dataOf(await messages({ kind: 'dm' })).truncated).toBe(false);
  });

  it('do not fail the read when only the names of a chat are missing', async () => {
    rooms.get(DM)!.events = history('dm', 1, NOW - HOUR);
    refuse = (kind) => (kind === 'joined_members' ? json({}, 500) : null);
    const data = dataOf(await messages({ context: 'direct' }));
    expect(data.items).toMatchObject([{ id: '$dm-0', title: null }]);
  });
});

describe('what a sync decides is what the rooms themselves would say', () => {
  const only = (id: string, room: Room) => rooms.set(id, room);

  it('keeps archived groups out, except a named one, which needs no sync', async () => {
    only('!archived:hs', {
      type: HYPHA_ROOM_TYPES.group,
      members: [ME, ANA, BO],
      archived: true,
      events: history('a', 1, NOW - HOUR),
    });
    expect(dataOf(await chats()).items).toEqual([]);
    expect(dataOf(await messages()).items).toEqual([]);
    requests = [];
    const named = dataOf(await messages({ roomId: '!archived:hs' }));
    expect(named.items.map((m) => m.id)).toEqual(['$a-0']);
    expect(count('sync')).toBe(0);
    expect(await messages({ roomId: '!elsewhere:hs' })).toMatchObject({
      ok: false,
      code: 'not_found',
    });
  });

  it('lists an untyped room only as an unbound group of three or more people', async () => {
    const events = history('u', 1, NOW - HOUR);
    only('!friends:hs', { type: null, members: [ME, ANA, BO, BOT], events });
    only('!bound:hs', { type: null, members: [ME, ANA, BO, BOT], events });
    only('!pair:hs', { type: null, members: [ME, ANA], events });
    only('!pair-and-bot:hs', { type: null, members: [ME, ANA, BOT], events });
    boundRooms.mockResolvedValue(new Set(['!bound:hs']));
    expect(dataOf(await chats()).items).toMatchObject([
      { roomId: '!friends:hs', kind: 'group', memberCount: 3 },
    ]);
    expect(dataOf(await messages()).items.map((m) => m.roomId)).toEqual([
      '!friends:hs',
    ]);
    expect(boundRooms).toHaveBeenCalledWith({
      roomIds: ['!friends:hs', '!bound:hs', '!pair-and-bot:hs'],
    });
    // The summary names everyone here, so nobody has to be asked.
    expect(requests.filter((r) => r.roomId !== null)).toEqual([]);
  });

  it('lists a signal only for its assignee, its latest team, or who is mentioned', async () => {
    const team = (id: string, ts: number, member: string, over: Event = {}) =>
      say(id, ts, {
        content: {
          msgtype: 'io.hypha.signal.team.v1',
          body: '[hypha:signal-team] team',
          memberMatrixUserIds: [member],
        },
        ...over,
      });
    const cases: Record<string, Event[]> = {
      '!none:hs': [say('$1', NOW - HOUR)],
      '!team:hs': [team('$2', NOW - HOUR, ME)],
      '!left:hs': [team('$3', NOW - 2 * HOUR, ME), team('$4', NOW - HOUR, BO)],
      '!deleted:hs': [
        team('$5', NOW - HOUR, ME, { unsigned: { redacted_because: {} } }),
      ],
      '!mentioned:hs': [
        say('$6', NOW - HOUR, {
          content: {
            msgtype: 'm.text',
            body: 'look',
            'm.mentions': { user_ids: [ME] },
          },
        }),
      ],
      // Past what the sync brings: the room is asked, once.
      '!busy:hs': [
        team('$7', NOW - 5 * HOUR, ME),
        ...history('busy', 60, NOW - HOUR),
      ],
      '!unlabelled:hs': [team('$8', NOW - HOUR, ME)],
    };
    for (const [id, events] of Object.entries(cases)) {
      only(id, { type: HYPHA_ROOM_TYPES.signal, members: [ME, ANA], events });
    }
    only('!mine:hs', { type: HYPHA_ROOM_TYPES.signal, members: [ME] });
    inbox.mockResolvedValue({
      ...EMPTY_INBOX,
      signals: [
        label('!mine:hs', { notified: true }),
        ...Object.keys(cases)
          .filter((id) => id !== '!unlabelled:hs')
          .map((id) => label(id, { notified: false })),
      ],
    });
    const data = dataOf(await chats());
    expect(data.items.map((c) => c.roomId).sort()).toEqual([
      '!busy:hs',
      '!mentioned:hs',
      '!mine:hs',
      '!team:hs',
    ]);
    expect(requests.filter((r) => r.roomId !== null)).toEqual([
      { kind: 'messages', roomId: '!busy:hs' },
    ]);
  });

  it('hides quiet spaces and empty proposals', async () => {
    const space = (roomId: string, slug: string, id: number) => ({
      id,
      slug,
      title: slug,
      parentId: null,
      chatRoomId: roomId,
      logoUrl: null,
      web3SpaceId: id,
      rootSlug: slug,
      rootTitle: slug,
    });
    const members = [ME, ANA];
    only('!live:hs', {
      type: HYPHA_ROOM_TYPES.space,
      members,
      events: history('l', 1, NOW - DAY),
    });
    only('!quiet:hs', {
      type: HYPHA_ROOM_TYPES.space,
      members,
      events: history('q', 1, NOW - 200 * DAY),
    });
    only('!empty:hs', { type: HYPHA_ROOM_TYPES.proposal, members });
    inbox.mockResolvedValue({
      ...EMPTY_INBOX,
      spaces: [space('!live:hs', 'live', 1), space('!quiet:hs', 'quiet', 2)],
      proposals: [label('!empty:hs')],
    });
    expect(dataOf(await chats()).items.map((c) => c.roomId)).toEqual([
      '!live:hs',
    ]);
    expect(requests).toHaveLength(2);
  });

  it('finds a Compass room that a proposal shares when the sync fails', async () => {
    only('!compass:hs', {
      type: HYPHA_ROOM_TYPES.context,
      name: 'Mission',
      members: [ME, ANA],
      events: history('c', 1, NOW - HOUR),
    });
    only('!proposal:hs', {
      type: HYPHA_ROOM_TYPES.proposal,
      name: 'Proposal',
      members: [ME, ANA],
      events: history('p', 1, NOW - HOUR),
    });
    inbox.mockResolvedValue({
      ...EMPTY_INBOX,
      proposals: [label('!compass:hs'), label('!proposal:hs')],
      contexts: [label('!compass:hs', { sectionKey: 'mission' })],
    });
    refuse = (kind) => (kind === 'sync' ? json({}, 502) : null);
    const data = dataOf(await chats({ kind: 'context' }));
    expect(data.items).toMatchObject([
      { roomId: '!compass:hs', kind: 'context' },
    ]);
    // The database already says that the other room is only a proposal.
    expect(askedAbout('!proposal:hs')).toEqual([]);
  });

  it('asks a room whose history the person may not see in full', async () => {
    // Dendrite says `limited: false` when it left out events the person may not see.
    only('!dm:hs', {
      type: HYPHA_ROOM_TYPES.dm,
      members: [ME, ANA],
      visibility: 'joined',
      events: history('v', 2, NOW - HOUR),
    });
    expect(dataOf(await messages()).items).toHaveLength(2);
    expect(count('messages')).toBe(1);
  });

  it('never uses a room that joined_rooms does not name', async () => {
    only('!dm:hs', { type: HYPHA_ROOM_TYPES.dm, members: [ME, ANA] });
    only('!left:hs', {
      type: HYPHA_ROOM_TYPES.dm,
      members: [ME, BO],
      events: history('x', 1, NOW - HOUR),
    });
    refuse = (kind) =>
      kind === 'joined_rooms' ? json({ joined_rooms: ['!dm:hs'] }) : null;
    expect(dataOf(await chats()).items.map((c) => c.roomId)).toEqual([
      '!dm:hs',
    ]);
    expect(dataOf(await messages()).items).toEqual([]);
    expect(askedAbout('!left:hs')).toEqual([]);
  });
});
