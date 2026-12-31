import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findLinks = vi.fn();
vi.mock('../signal-discussions', () => ({
  findPersonMatrixLinks: (_r: unknown, ...a: unknown[]) => findLinks(...a),
}));
const decrypt = vi.fn();
vi.mock('../../common/server/decrypt-matrix-token', () => ({
  decryptMatrixToken: (...a: unknown[]) => decrypt(...a),
}));
const env = vi.hoisted(() => ({
  homeserver: 'https://matrix.example' as string | null,
  bot: 'bot-token' as string | null,
  more: [] as string[],
}));
vi.mock('../../matrix/server/matrix-http-client', () => ({
  getMatrixHomeserverUrl: () => env.homeserver,
  getMatrixBotAsToken: () => env.bot,
  getMatrixAdditionalBotAsTokens: () => env.more,
}));

import {
  MatrixRequestError,
  createBotRoom,
  finishBotRoom,
  joinPersonToRoom,
  openBotMatrix,
  openPersonMatrix,
  readPersonAttention,
} from '../person-matrix';
import { createRoomSession } from '../../matrix/server/room-session';

const ME = '@me:matrix.example';
const request = { actor: { kind: 'guest' } } as never;
const link = (environment: string, matrixUserId = ME) => ({
  environment,
  matrixUserId,
  encryptedAccessToken: `enc-${environment}`,
});
const open = (personId = 7, environment: string | null = 'production') =>
  openPersonMatrix(request, { personId, environment });

const http = vi.fn();
const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

beforeEach(() => {
  vi.clearAllMocks();
  // Also drops queued answers, so no test sees another's.
  http.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', http);
  env.homeserver = 'https://matrix.example';
  env.bot = 'bot-token';
  env.more = [];
  findLinks.mockResolvedValue([link('production')]);
  decrypt.mockImplementation((value: string) => `token-of-${value}`);
  http.mockImplementation(async () => answer(200, { user_id: ME }));
});

describe('openPersonMatrix', () => {
  it('opens the link of this environment with its own token', async () => {
    findLinks.mockResolvedValue([
      link('preview', '@other:matrix.example'),
      link('production'),
    ]);
    const p = await open();
    expect(findLinks).toHaveBeenCalledWith({ personId: 7 });
    expect(p.matrixUserIds).toEqual(['@other:matrix.example', ME]);
    expect(p.session).toMatchObject({ kind: 'ok', matrixUserId: ME });
    const [url, init] = http.mock.calls[0]!;
    expect(url).toBe('https://matrix.example/_matrix/client/v3/account/whoami');
    expect(init.headers.Authorization).toBe('Bearer token-of-enc-production');
    expect(init.redirect).toBe('error');
  });

  it('a token that answers as another account is never used', async () => {
    http.mockImplementation(async () =>
      answer(200, { user_id: '@someone:matrix.example' }),
    );
    expect((await open()).session).toEqual({
      kind: 'not_linked',
      why: 'identity_mismatch',
    });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(
      /token-of|someone/,
    );
  });

  it.each([401, 403])(
    'a token the homeserver refuses (%i) is not linked',
    async (status) => {
      http.mockImplementation(async () =>
        answer(status, { errcode: 'M_UNKNOWN_TOKEN' }),
      );
      expect(await open()).toEqual({
        matrixUserIds: [ME],
        session: { kind: 'not_linked', why: 'session_failed' },
      });
    },
  );

  it('says why there is no session, and Matrix is not asked', async () => {
    const why = async (...args: Parameters<typeof open>): Promise<unknown> => {
      const p = await open(...args);
      return p.session.kind === 'not_linked' ? p.session.why : p.session.kind;
    };
    // The host maps to no environment: no link can match.
    expect(await why(7, null)).toBe('environment_unknown');
    // Links exist, none for this environment.
    expect(await why(7, 'preview')).toBe('wrong_environment');
    decrypt.mockImplementation(() => {
      throw new Error('bad');
    });
    expect(await why()).toBe('token_unreadable');
    decrypt.mockImplementation(() => ' ');
    expect(await why()).toBe('token_unreadable');
    // The person has no link at all.
    findLinks.mockResolvedValue([]);
    expect(await open()).toEqual({
      matrixUserIds: [],
      session: { kind: 'not_linked', why: 'no_account' },
    });
    expect(http).not.toHaveBeenCalled();
  });

  it('Matrix down is an error, not "not linked"', async () => {
    http.mockImplementation(async () => answer(502, {}));
    await expect(open()).rejects.toBeInstanceOf(MatrixRequestError);
    http.mockRejectedValue(new Error('network token-of-enc-production'));
    await expect(open()).rejects.toMatchObject({
      status: 0,
      message: 'Matrix request failed',
    });
    env.homeserver = null;
    await expect(open()).rejects.toBeInstanceOf(MatrixRequestError);
  });
});

describe('openBotMatrix and joinPersonToRoom', () => {
  it('no bot without its token', async () => {
    env.bot = null;
    expect(await openBotMatrix()).toBeNull();
    expect(http).not.toHaveBeenCalled();
  });

  const bot = () =>
    createRoomSession({
      homeserver: 'https://matrix.example',
      accessToken: 'bot-token',
    });
  const calls = () =>
    http.mock.calls.map(([url, init]) => [
      init.headers.Authorization,
      String(url).replace('https://matrix.example/_matrix/client/v3', ''),
    ]);
  const join = () =>
    joinPersonToRoom({ roomId: '!r:x', matrixUserId: ME, bot: bot() });

  it('invites, then joins as the person; an invite that fails does not stop it', async () => {
    http
      .mockResolvedValueOnce(answer(403, { errcode: 'M_FORBIDDEN' }))
      .mockResolvedValueOnce(answer(200, { room_id: '!r:x' }));
    expect(await join()).toBe(true);
    expect(calls()).toEqual([
      ['Bearer bot-token', '/rooms/!r%3Ax/invite'],
      ['Bearer bot-token', '/join/!r%3Ax?user_id=%40me%3Amatrix.example'],
    ]);
  });

  it('tries the other environments’ bots when the account is not in this one’s namespace', async () => {
    env.more = ['second'];
    http
      .mockResolvedValueOnce(answer(200, {}))
      .mockResolvedValueOnce(answer(403, { errcode: 'M_FORBIDDEN' }))
      .mockResolvedValueOnce(answer(200, { room_id: '!r:x' }));
    expect(await join()).toBe(true);
    expect(calls()[2]![0]).toBe('Bearer second');
    http.mockReset();
    http.mockImplementation(async () => answer(403, {}));
    expect(await join()).toBe(false);
  });

  it.each([429, 500])(
    'an invite that ends with %i is passed on, not read as a refusal',
    async (status) => {
      http.mockResolvedValueOnce(answer(status, { retry_after_ms: 1500 }));
      await expect(join()).rejects.toMatchObject({
        status,
        retryAfterMs: 1500,
      });
      expect(http).toHaveBeenCalledTimes(1);
    },
  );

  it('an invite with no answer is passed on', async () => {
    http.mockRejectedValueOnce(new Error('network'));
    await expect(join()).rejects.toMatchObject({ status: 0 });
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('a join with no answer is an error', async () => {
    http
      .mockResolvedValueOnce(answer(200, {}))
      .mockResolvedValueOnce(answer(500, {}));
    await expect(join()).rejects.toBeInstanceOf(MatrixRequestError);
  });
});

describe('createRoomSession', () => {
  const s = () =>
    createRoomSession({
      homeserver: 'https://matrix.example',
      accessToken: 't',
    });
  const path = () => new URL(String(http.mock.calls.at(-1)![0]));

  it('reads state and latest messages of every room with one complete, filtered sync', async () => {
    const event = (id: string) => ({ type: 'm.room.message', event_id: id });
    http.mockResolvedValueOnce(
      answer(200, {
        next_batch: 's1',
        rooms: {
          join: {
            '!r:x': {
              state: {
                events: [
                  {
                    type: 'm.room.create',
                    state_key: '',
                    content: { type: 't' },
                  },
                  {
                    type: 'm.room.name',
                    state_key: 'odd',
                    content: { name: 'n' },
                  },
                  { type: 'm.room.name', state_key: '', content: 'broken' },
                ],
              },
              summary: { 'm.heroes': [ME, 5], 'm.joined_member_count': 3 },
              timeline: {
                events: [event('$old'), event('$new')],
                limited: true,
              },
            },
            '!empty:x': {},
          },
          invite: { '!invited:x': {} },
        },
      }),
    );
    const rooms = await s().syncRooms({
      stateTypes: ['m.room.create'],
      messagesPerRoom: 50,
      timeoutMs: 8_000,
    });
    expect([...rooms.keys()]).toEqual(['!r:x', '!empty:x']);
    expect(rooms.get('!r:x')).toEqual({
      state: new Map([['m.room.create', { type: 't' }]]),
      heroes: [ME],
      joinedCount: 3,
      invitedCount: null,
      messages: [event('$new'), event('$old')],
      limited: true,
    });
    expect(rooms.get('!empty:x')).toMatchObject({
      messages: [],
      limited: false,
    });
    const query = path().searchParams;
    expect(path().pathname).toBe('/_matrix/client/v3/sync');
    // A `since` would make the homeserver delete the to-device messages of the person's app.
    expect(query.has('since')).toBe(false);
    expect(query.get('timeout')).toBe('0');
    expect(query.get('set_presence')).toBe('offline');
    expect(JSON.parse(query.get('filter')!).room).toMatchObject({
      state: { types: ['m.room.create'] },
      timeline: { types: ['m.room.message'], limit: 50 },
    });
    http.mockResolvedValueOnce(answer(200, {}));
    const none = { stateTypes: [], messagesPerRoom: 1, timeoutMs: 1_000 };
    expect(await s().syncRooms(none)).toEqual(new Map());
  });

  it('reads membership: absent is null, anything unknown is an error', async () => {
    http.mockResolvedValueOnce(answer(200, { membership: 'ban' }));
    expect(await s().membership('!r:x', ME)).toBe('ban');
    expect(path().pathname).toBe(
      '/_matrix/client/v3/rooms/!r%3Ax/state/m.room.member/%40me%3Amatrix.example',
    );
    http.mockResolvedValueOnce(answer(404, { errcode: 'M_NOT_FOUND' }));
    expect(await s().membership('!r:x', ME)).toBeNull();
    http.mockResolvedValueOnce(answer(200, { membership: 'odd' }));
    await expect(s().membership('!r:x', ME)).rejects.toBeInstanceOf(
      MatrixRequestError,
    );
    http.mockResolvedValueOnce(answer(403, { errcode: 'M_FORBIDDEN' }));
    await expect(s().membership('!r:x', ME)).rejects.toMatchObject({
      status: 403,
      errcode: 'M_FORBIDDEN',
    });
  });

  it('lists joined rooms and joined members, and one state event', async () => {
    http.mockResolvedValueOnce(
      answer(200, { joined_rooms: ['!a:x', '  ', 3, '!b:x'] }),
    );
    expect(await s().joinedRooms()).toEqual(['!a:x', '!b:x']);
    expect(path().pathname).toBe('/_matrix/client/v3/joined_rooms');

    http.mockResolvedValueOnce(
      answer(200, {
        joined: {
          '@ana:x': { display_name: ' Ana ' },
          '  ': { display_name: 'skip' },
          '@bot:x': { display_name: '' },
        },
      }),
    );
    expect(await s().joinedMembers('!r:x')).toEqual([
      { userId: '@ana:x', displayName: 'Ana' },
      { userId: '@bot:x', displayName: null },
    ]);
    expect(path().pathname).toBe(
      '/_matrix/client/v3/rooms/!r%3Ax/joined_members',
    );
    http.mockResolvedValueOnce(answer(403, { errcode: 'M_FORBIDDEN' }));
    expect(await s().joinedMembers('!r:x')).toEqual([]);

    http.mockResolvedValueOnce(answer(200, { name: 'Water' }));
    expect(await s().state('!r:x', 'm.room.name')).toEqual({ name: 'Water' });
    expect(path().pathname).toBe(
      '/_matrix/client/v3/rooms/!r%3Ax/state/m.room.name/',
    );
    http.mockResolvedValueOnce(answer(404, { errcode: 'M_NOT_FOUND' }));
    expect(await s().state('!r:x', 'm.room.name')).toBeNull();
  });

  it('asks for room messages only, newest first', async () => {
    http.mockResolvedValueOnce(answer(200, { chunk: [1], end: 't2' }));
    expect(await s().messages('!r:x', { limit: 10, from: 't1' })).toEqual({
      chunk: [1],
      end: 't2',
    });
    expect(Object.fromEntries(path().searchParams)).toEqual({
      dir: 'b',
      limit: '10',
      from: 't1',
      filter: '{"types":["m.room.message"]}',
    });
    http.mockResolvedValueOnce(answer(200, {}));
    await s().messages('!r:x', { limit: 10, senders: [ME] });
    expect(JSON.parse(path().searchParams.get('filter') ?? '')).toEqual({
      types: ['m.room.message'],
      senders: [ME],
    });
    http.mockResolvedValueOnce(answer(200, {}));
    expect(await s().messages('!r:x', { limit: 10 })).toEqual({
      chunk: [],
      end: null,
    });
  });

  it('room type, event and send', async () => {
    http.mockResolvedValueOnce(answer(200, { type: 'io.hypha.room.signal' }));
    expect(await s().roomType('!r:x')).toBe('io.hypha.room.signal');
    http.mockResolvedValueOnce(answer(200, {}));
    expect(await s().roomType('!r:x')).toBeNull();
    for (const status of [400, 403, 404]) {
      http.mockResolvedValueOnce(answer(status, {}));
      expect(await s().event('!r:x', '$e')).toBeNull();
    }
    http.mockResolvedValueOnce(answer(200, { event_id: '$e' }));
    expect(await s().send('!r:x', 'txn', { body: 'x' })).toBe('$e');
    expect(http.mock.calls.at(-1)![1]).toMatchObject({
      method: 'PUT',
      body: '{"body":"x"}',
      redirect: 'error',
    });
    expect(path().pathname).toBe(
      '/_matrix/client/v3/rooms/!r%3Ax/send/m.room.message/txn',
    );
    http.mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    await expect(s().send('!r:x', 'txn', {})).rejects.toMatchObject({
      errcode: 'M_NOT_JSON',
    });
    http.mockResolvedValueOnce(
      answer(429, { errcode: 'M_LIMIT_EXCEEDED', retry_after_ms: 900 }),
    );
    await expect(s().send('!r:x', 'txn', {})).rejects.toMatchObject({
      status: 429,
      retryAfterMs: 900,
    });
  });
});

describe('createBotRoom and finishBotRoom (#2610 batch 4a)', () => {
  const BOT = '@hypha_bot:matrix.example';
  const OTHER_BOT = '@other_bot:matrix.example';
  const ROOM = '!new:matrix.example';
  type Call = { url: string; method: string; body: unknown; auth: string };
  const calls: Call[] = [];
  const route = (fail: Partial<Record<string, number>> = {}) =>
    http.mockImplementation(async (url: string, init: RequestInit) => {
      const auth = String(
        (init.headers as Record<string, string>).Authorization,
      );
      const method = init.method ?? 'GET';
      calls.push({
        url,
        method,
        body: init.body ? JSON.parse(String(init.body)) : null,
        auth,
      });
      const path = new URL(url).pathname;
      for (const [key, status] of Object.entries(fail)) {
        if (`${method} ${path}`.includes(key)) {
          return answer(status!, { errcode: 'M_FORBIDDEN' });
        }
      }
      if (path.endsWith('/account/whoami')) {
        return answer(200, {
          user_id: auth.includes('other-token') ? OTHER_BOT : BOT,
        });
      }
      if (path.endsWith('/createRoom')) return answer(200, { room_id: ROOM });
      if (path.includes('m.room.power_levels') && method === 'GET') {
        return answer(200, {
          users: { [BOT]: 100 },
          events: { 'm.room.name': 50 },
          state_default: 50,
        });
      }
      return answer(200, {});
    });

  beforeEach(() => {
    calls.length = 0;
    route();
  });

  const finished = async (admin: string | null) => {
    const bot = await openBotMatrix();
    await finishBotRoom({ roomId: ROOM, bot: bot!.session, admin });
  };

  it('creates a private room of the type as the bot, with nobody else in it', async () => {
    env.more = ['other-token'];
    const r = await createBotRoom({
      title: '  Water  ',
      type: 'io.hypha.room.signal',
    });
    expect(r?.roomId).toBe(ROOM);
    const create = calls.find((c) => c.url.endsWith('/createRoom'))!;
    expect(create.auth).toBe('Bearer bot-token');
    expect(create.body).toEqual({
      name: 'Water',
      preset: 'private_chat',
      visibility: 'private',
      creation_content: { type: 'io.hypha.room.signal' },
    });
    expect(calls.some((c) => /invite|\/join\//.test(c.url))).toBe(false);
  });

  it('finishing adds the other bots, opens calls, and gives the admin and bots full rights', async () => {
    env.more = ['other-token'];
    await finished(ME);
    // Nobody but the bots is invited: people join by opening or commenting.
    const invites = calls.filter((c) => c.url.endsWith('/invite'));
    expect(invites.map((c) => c.body)).toEqual([{ user_id: OTHER_BOT }]);
    expect(
      calls.some(
        (c) => c.url.includes('/join/') && c.auth === 'Bearer other-token',
      ),
    ).toBe(true);
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.body).toEqual({
      users: { [BOT]: 100, [ME]: 100, [OTHER_BOT]: 100 },
      events: {
        'm.room.name': 50,
        'org.matrix.msc3401.call': 0,
        'org.matrix.msc3401.call.member': 0,
        'm.call.member': 0,
      },
      state_default: 50,
    });
  });

  it('without an admin, only the bots get full rights', async () => {
    await finished(null);
    const put = calls.find((c) => c.method === 'PUT')!;
    expect((put.body as { users: object }).users).toEqual({ [BOT]: 100 });
  });

  it('finishing is best effort: refused invites and rights never throw', async () => {
    env.more = ['other-token'];
    route({ '/invite': 403, 'PUT ': 500 });
    await expect(finished(ME)).resolves.toBeUndefined();
    const put = calls.find((c) => c.method === 'PUT')!;
    expect((put.body as { users: object }).users).toEqual({
      [BOT]: 100,
      [ME]: 100,
    });
  });

  it('a refused creation throws; no bot configured gives null', async () => {
    route({ '/createRoom': 403 });
    await expect(
      createBotRoom({ title: 'W', type: 't' }),
    ).rejects.toBeInstanceOf(MatrixRequestError);
    env.bot = null;
    expect(await createBotRoom({ title: 'W', type: 't' })).toBeNull();
  });

  it('the room session leaves a room as its own account', async () => {
    const session = createRoomSession({
      homeserver: 'https://matrix.example',
      accessToken: 'bot-token',
    });
    await session.leave(ROOM);
    expect(calls.at(-1)).toMatchObject({
      method: 'POST',
      url: `https://matrix.example/_matrix/client/v3/rooms/${encodeURIComponent(
        ROOM,
      )}/leave`,
    });
  });
});

describe('readPersonAttention (#2864)', () => {
  const NOW = Date.UTC(2026, 11, 2);
  const read = (environment: string | null = 'production') =>
    readPersonAttention(request, { personId: 7, environment }, { now: NOW });
  const DAY = 24 * 60 * 60 * 1000;

  it('reads the map with the person’s own token (whoami first), never the bot’s; old entries are left out', async () => {
    http.mockImplementation(async (url: string) =>
      url.endsWith('/account/whoami')
        ? answer(200, { user_id: ME })
        : answer(200, {
            rooms: {
              '!a:matrix.example': { eventId: '$1', ts: NOW - DAY },
              '!old:matrix.example': { eventId: '$2', ts: NOW - 31 * DAY },
            },
          }),
    );
    expect(await read()).toEqual({
      ok: true,
      mentions: [{ roomId: '!a:matrix.example', ts: NOW - DAY }],
    });
    expect(findLinks).toHaveBeenCalledWith({ personId: 7 });
    const [url, init] = http.mock.calls[1]!;
    expect(url).toBe(
      `https://matrix.example/_matrix/client/v3/user/${encodeURIComponent(
        ME,
      )}/account_data/io.hypha.attention`,
    );
    expect(url).not.toContain('user_id=');
    expect(init.headers.Authorization).toBe('Bearer token-of-enc-production');
  });

  it('no map yet reads as no mentions', async () => {
    http.mockImplementation(async (url: string) =>
      url.endsWith('/account/whoami')
        ? answer(200, { user_id: ME })
        : answer(404, { errcode: 'M_NOT_FOUND' }),
    );
    expect(await read()).toEqual({ ok: true, mentions: [] });
  });

  it('no usable session (no link here, no environment) says why and Matrix is not read', async () => {
    findLinks.mockResolvedValue([link('preview')]);
    expect(await read()).toEqual({ ok: false, why: 'wrong_environment' });
    expect(await read(null)).toEqual({ ok: false, why: 'environment_unknown' });
    findLinks.mockResolvedValue([]);
    expect(await read()).toEqual({ ok: false, why: 'no_account' });
    expect(http).not.toHaveBeenCalled();
  });

  it('Matrix failing says so, not an error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    http.mockImplementation(async (url: string) =>
      url.endsWith('/account/whoami')
        ? answer(200, { user_id: ME })
        : answer(500, { errcode: 'M_UNKNOWN' }),
    );
    expect(await read()).toEqual({ ok: false, why: 'matrix_unavailable' });
    http.mockRejectedValue(new Error('network'));
    expect(await read()).toEqual({ ok: false, why: 'matrix_unavailable' });
  });

  it('a database failure is thrown', async () => {
    findLinks.mockRejectedValue(new Error('db down'));
    await expect(read()).rejects.toThrow('db down');
  });
});
