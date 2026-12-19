import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_r: unknown, ...a: unknown[]) => findSpace(...a),
}));
const decide = vi.fn();
vi.mock('../../access/policy', () => ({
  decideSpaceAccess: (...a: unknown[]) => decide(...a),
}));
vi.mock('../../access/chain-reads', () => ({ readMemberAndDelegate: vi.fn() }));
const findRoom = vi.fn();
const bindings = vi.fn();
const names = vi.fn();
vi.mock('../../data-access/signal-discussions', () => ({
  findSignalRoom: (_r: unknown, ...a: unknown[]) => findRoom(...a),
  findRoomBindings: (_r: unknown, ...a: unknown[]) => bindings(...a),
  selectMatrixAccountNames: (_r: unknown, ...a: unknown[]) => names(...a),
}));
const openPerson = vi.fn();
const openBot = vi.fn();
vi.mock('../../data-access/person-matrix', async () => ({
  MatrixRequestError: (await import('../../matrix/server/room-session'))
    .MatrixRequestError,
  openPersonMatrix: (_r: unknown, ...a: unknown[]) => openPerson(...a),
  openBotMatrix: () => openBot(),
  joinPersonToRoom: () => {
    throw new Error('a read must never join');
  },
}));

import { getSignalDiscussion } from '../get-signal-discussion';
import { MatrixRequestError } from '../../matrix/server/room-session';

/** Any channel: the data modules are faked, so the id only has to be present. */
const TEST_CHANNEL_ID = 'test-channel';

const ROOM = '!room:matrix.example';
const ME = '@prod_privy_did_privy_me:matrix.example';
const ANA = '@prod_privy_did_privy_ana:matrix.example';
const BOT = '@hypha_bot_prod:matrix.hypha.earth';
const SIGNAL_ROOM = 'io.hypha.room.signal';

const caller = {
  kind: 'user',
  // As the real caller has it: no `sub` (#790).
  person: { id: 7 },
  address: '0x00000000000000000000000000000000000000aa',
  via: { clientId: 'c', scopes: ['spaces:read'], spaceGrants: null },
} as never;

const message = (id: string, body: string, sender = ANA) => ({
  type: 'm.room.message',
  event_id: id,
  sender,
  origin_server_ts: 1_700_000_000_000,
  content: { msgtype: 'm.text', body },
});

const session = (over: Record<string, unknown> = {}) => ({
  whoAmI: vi.fn(),
  membership: vi.fn<[string, string], Promise<string | null>>(
    async () => 'join',
  ),
  roomType: vi.fn(async () => SIGNAL_ROOM as string | null),
  messages: vi.fn(async () => ({
    chunk: [message('$2', 'second', ME), message('$1', 'first')] as unknown[],
    end: null as string | null,
  })),
  event: vi.fn(),
  send: vi.fn(),
  invite: vi.fn(),
  joinAs: vi.fn(),
  ...over,
});
let mine: ReturnType<typeof session>;
let bot: ReturnType<typeof session>;
const readMembership = vi.fn();

const run = (input: Record<string, unknown> = {}, c: unknown = caller) =>
  getSignalDiscussion(
    {
      spaceSlug: 'alpha',
      signalSlug: 'coh-1',
      pageSize: 20,
      ...input,
    } as never,
    { actor: c as never, channelId: TEST_CHANNEL_ID },
    { environment: 'production', readMembership },
  );
const linked = (s = mine) => ({
  matrixUserIds: [ME],
  session: { kind: 'ok', matrixUserId: ME, session: s },
});
const notLinked = (ids: string[] = []) => ({
  matrixUserIds: ids,
  session: { kind: 'not_linked', why: 'no_account' },
});
/** The person is not in the room: their own state read is refused by the homeserver. */
const outside = () =>
  session({
    membership: vi.fn(async () => {
      throw new MatrixRequestError(403, 'M_FORBIDDEN');
    }),
  });
/** The person's session in the preview tests: they are not in the room. */
let away: ReturnType<typeof session>;
const noMessagesRead = () => {
  expect(away.messages).not.toHaveBeenCalled();
  expect(mine.messages).not.toHaveBeenCalled();
  expect(bot.messages).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mine = session();
  away = outside();
  // The bot sees itself joined and the person absent.
  bot = session({
    membership: vi.fn(async (_room: string, id: string) =>
      id === BOT ? 'join' : null,
    ),
  });
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ outcome: 'full' });
  findRoom.mockResolvedValue({
    id: 1,
    slug: 'coh-1',
    archived: false,
    roomId: ROOM,
  });
  bindings.mockResolvedValue({
    signalIds: [1],
    sectionIds: [],
    elsewhere: false,
  });
  openPerson.mockResolvedValue(linked());
  openBot.mockResolvedValue({ matrixUserId: BOT, session: bot });
  readMembership.mockResolvedValue({ isMember: true, isDelegate: false });
  names.mockResolvedValue(
    new Map([
      [ANA, 'Ana Example'],
      [ME, null],
    ]),
  );
});

describe('getSignalDiscussion: as the person', () => {
  it('reads the room with the person’s own session and returns no Matrix id', async () => {
    const r = await run();
    expect(openPerson).toHaveBeenCalledWith({
      personId: 7,
      environment: 'production',
    });
    expect(mine.messages).toHaveBeenCalledWith(ROOM, { limit: 250 });
    expect(openBot).not.toHaveBeenCalled();
    expect(r).toMatchObject({
      ok: true,
      data: {
        signalSlug: 'coh-1',
        spaceSlug: 'alpha',
        hasDiscussion: true,
        participant: true,
        nextAfter: null,
        truncated: false,
        items: [
          {
            id: '$2',
            text: 'second',
            isMine: true,
            authorKind: 'person',
            authorName: null,
          },
          {
            id: '$1',
            text: 'first',
            isMine: false,
            authorKind: 'person',
            authorName: 'Ana Example',
          },
        ],
      },
    });
    expect(JSON.stringify(r)).not.toMatch(/matrix\.example|privy/);
  });

  it('marks Hypha’s own messages and authors nobody knows', async () => {
    mine.messages.mockResolvedValue({
      chunk: [
        message('$2', `hello ${ANA}`, BOT),
        message('$1', 'x', '@gone:matrix.example'),
      ],
      end: null,
    });
    const r = await run();
    expect(r.ok && r.data.items).toMatchObject([
      { authorKind: 'hypha', authorName: null, text: 'hello @Ana Example' },
      { authorKind: 'unknown', authorName: null },
    ]);
  });

  it('a room from before rooms had a type is readable by someone in it', async () => {
    mine.roomType.mockResolvedValue(null);
    expect((await run()).ok).toBe(true);
  });

  it.each(['io.hypha.room.dm', 'io.hypha.room.group', 'io.hypha.room.space'])(
    'a signal that points at another kind of room (%s) is refused, even for someone in it',
    async (type) => {
      mine.roomType.mockResolvedValue(type);
      expect(await run()).toMatchObject({
        code: 'discussion_unavailable',
        field: 'room',
      });
      noMessagesRead();
    },
  );

  it('an archived signal can be read', async () => {
    findRoom.mockResolvedValue({
      id: 1,
      slug: 'coh-1',
      archived: true,
      roomId: ROOM,
    });
    expect(await run()).toMatchObject({ ok: true, data: { archived: true } });
  });

  it('a person in the room who is not a member of the space still reads what Matrix shows them', async () => {
    readMembership.mockResolvedValue({ isMember: false, isDelegate: false });
    expect(await run()).toMatchObject({ data: { participant: true } });
    expect(readMembership).not.toHaveBeenCalled();
  });
});

describe('getSignalDiscussion: preview', () => {
  beforeEach(() => {
    openPerson.mockResolvedValue(linked(away));
  });

  it('a member who is not in the room reads through the bot, and nobody is added', async () => {
    const r = await run();
    expect(r).toMatchObject({ ok: true, data: { participant: false } });
    expect(r.ok && r.data.items).toHaveLength(2);
    expect(readMembership).toHaveBeenCalledWith(
      50,
      '0x00000000000000000000000000000000000000aa',
    );
    expect(bot.messages).toHaveBeenCalled();
    for (const write of [bot.invite, bot.joinAs, bot.send]) {
      expect(write).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['never opened the chat', () => notLinked()],
    ['a stored token that is no longer valid', () => notLinked([ME])],
  ])('works for a person with %s', async (_name, person) => {
    openPerson.mockResolvedValue(person());
    expect(await run()).toMatchObject({
      ok: true,
      data: { participant: false },
    });
  });

  it('a delegate may read too', async () => {
    readMembership.mockResolvedValue({ isMember: false, isDelegate: true });
    expect((await run()).ok).toBe(true);
  });

  it('someone who can see the space but is neither member nor delegate may not', async () => {
    readMembership.mockResolvedValue({ isMember: false, isDelegate: false });
    expect(await run()).toMatchObject({
      code: 'discussion_unavailable',
      field: 'members_only',
    });
    expect(openBot).not.toHaveBeenCalled();
    noMessagesRead();
  });

  it('a person with no wallet, or a chain that cannot be read, gets nothing', async () => {
    expect(
      await run({}, { ...(caller as object), address: null }),
    ).toMatchObject({ field: 'members_only' });
    readMembership.mockRejectedValue(new Error('rpc'));
    expect(await run()).toMatchObject({ code: 'access_check_failed' });
    noMessagesRead();
  });

  it.each(['leave', 'ban', 'knock'])(
    'a person whose room membership is "%s" gets no preview',
    async (membership) => {
      bot.membership.mockImplementation(async (_r: string, id: string) =>
        id === BOT ? 'join' : membership,
      );
      expect(await run()).toMatchObject({
        code: 'discussion_unavailable',
        field: 'removed',
      });
      noMessagesRead();
    },
  );

  it('a removal of any of the person’s accounts counts', async () => {
    openPerson.mockResolvedValue(notLinked([ME, '@prev_me:matrix.example']));
    bot.membership.mockImplementation(async (_r: string, id: string) =>
      id === BOT ? 'join' : id === ME ? null : 'ban',
    );
    expect(await run()).toMatchObject({ field: 'removed' });
    noMessagesRead();
  });

  it('an invited person gets a preview', async () => {
    bot.membership.mockImplementation(async (_r: string, id: string) =>
      id === BOT ? 'join' : 'invite',
    );
    expect((await run()).ok).toBe(true);
  });

  it('an untyped room, or one of another kind, has no preview', async () => {
    for (const type of [null, 'io.hypha.room.space']) {
      bot.roomType.mockResolvedValue(type);
      expect(await run()).toMatchObject({ field: 'not_joined' });
    }
    noMessagesRead();
  });

  it('the bot is never made to join: not in the room, or not configured, means no preview', async () => {
    bot.membership.mockImplementation(async () => {
      throw new MatrixRequestError(403, 'M_FORBIDDEN');
    });
    expect(await run()).toMatchObject({ field: 'not_joined' });
    bot.membership.mockImplementation(async () => 'leave');
    expect(await run()).toMatchObject({ field: 'not_joined' });
    openBot.mockResolvedValue(null);
    expect(await run()).toMatchObject({ field: 'not_joined' });
    expect(bot.joinAs).not.toHaveBeenCalled();
    noMessagesRead();
  });
});

describe('getSignalDiscussion: refusals', () => {
  it.each([
    ['nothing points at', [], [], [], false],
    ['another signal alone points at', [2], [], [], false],
    ['another signal points at too', [1, 2], [], [], false],
    ['a compass section points at too', [1], [9], [], false],
    ['a proposal points at too', [1], [], [9], false],
    ['a space or quest points at too', [1], [], [], true],
  ])(
    'a room that %s is refused, whoever asks',
    async (_n, signalIds, sectionIds, documentIds, elsewhere) => {
      bindings.mockResolvedValue({
        signalIds,
        sectionIds,
        documentIds,
        elsewhere,
      });
      expect(await run()).toMatchObject({
        code: 'discussion_unavailable',
        field: 'room',
      });
      expect(openPerson).not.toHaveBeenCalled();
      noMessagesRead();
    },
  );

  it('unknown space, hidden space, signal of another space: not found', async () => {
    findSpace.mockResolvedValueOnce(null);
    expect(await run()).toMatchObject({ code: 'not_found' });
    decide.mockResolvedValueOnce({
      outcome: 'none',
      failure: { ok: false, code: 'forbidden' },
    });
    expect(await run()).toMatchObject({ code: 'not_found' });
    findRoom.mockResolvedValueOnce(null);
    expect(await run()).toMatchObject({ code: 'not_found' });
    expect(findRoom).toHaveBeenCalledWith({ spaceId: 5, slug: 'coh-1' });
    expect(bindings).not.toHaveBeenCalled();
    noMessagesRead();
  });

  it('a guest is refused', async () => {
    expect(await run({}, { kind: 'guest' })).toMatchObject({
      code: 'unauthenticated',
    });
  });

  it('no room: an empty discussion, and Matrix is not asked', async () => {
    findRoom.mockResolvedValue({
      id: 1,
      slug: 'coh-1',
      archived: false,
      roomId: null,
    });
    expect(await run()).toMatchObject({
      ok: true,
      data: { hasDiscussion: false, items: [], nextAfter: null },
    });
    expect(openPerson).not.toHaveBeenCalled();
  });

  it('Matrix down: unavailable, never an empty discussion, and nothing private in the log', async () => {
    openPerson.mockRejectedValue(new MatrixRequestError(0, null));
    expect(await run()).toMatchObject({ code: 'access_check_failed' });
    openPerson.mockResolvedValue(
      linked(
        session({
          membership: vi.fn(async () => {
            throw new MatrixRequestError(502, null);
          }),
        }),
      ),
    );
    expect(await run()).toMatchObject({ code: 'access_check_failed' });
    expect(openBot).not.toHaveBeenCalled();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(
      /matrix\.example|privy/,
    );
  });
});

describe('getSignalDiscussion: pages', () => {
  const room = (n: number) =>
    Array.from({ length: n }, (_, i) => message(`$${n - i}`, `m${n - i}`));
  const ids = (r: Awaited<ReturnType<typeof run>>) =>
    r.ok ? r.data.items.map((m) => m.id) : r;

  it('walks older messages; a message that arrives meanwhile shifts nothing', async () => {
    mine.messages.mockResolvedValue({ chunk: room(5), end: null });
    const first = await run({ pageSize: 2 });
    expect(ids(first)).toEqual(['$5', '$4']);
    expect(first.ok && first.data.nextAfter).toBe('$4');
    mine.messages.mockResolvedValue({ chunk: room(6), end: null });
    expect(ids(await run({ pageSize: 2, after: '$4' }))).toEqual(['$3', '$2']);
    const last = await run({ pageSize: 2, after: '$2' });
    expect(ids(last)).toEqual(['$1']);
    expect(last.ok && last.data.nextAfter).toBeNull();
  });

  it('finds its place after the cursor’s message was deleted; an unknown one is refused', async () => {
    const chunk = room(3);
    (chunk[1] as { content: object }).content = {};
    mine.messages.mockResolvedValue({ chunk, end: null });
    expect(ids(await run({ after: '$2' }))).toEqual(['$1']);
    expect(await run({ after: '$nope' })).toMatchObject({
      code: 'invalid_input',
      field: 'cursor',
    });
  });

  it('a cursor that moved beyond the read limit gives an empty page, marked truncated', async () => {
    mine.messages.mockResolvedValue({ chunk: room(1), end: 'same' });
    expect(await run({ after: '$old' })).toMatchObject({
      ok: true,
      data: { items: [], nextAfter: null, truncated: true },
    });
  });

  it('an edit on a newer room page reaches its message on an older one', async () => {
    mine.messages
      .mockResolvedValueOnce({
        chunk: [
          {
            ...message('$e', '* new'),
            content: {
              msgtype: 'm.text',
              body: '* new',
              'm.new_content': { msgtype: 'm.text', body: 'new' },
              'm.relates_to': { rel_type: 'm.replace', event_id: '$1' },
            },
          },
        ],
        end: 't1',
      })
      .mockResolvedValueOnce({ chunk: [message('$1', 'old')], end: null });
    const r = await run();
    expect(r.ok && r.data.items).toMatchObject([
      { id: '$1', text: 'new', edited: true },
    ]);
    expect(mine.messages).toHaveBeenLastCalledWith(ROOM, {
      limit: 250,
      from: 't1',
    });
  });

  it('stops at the read limit or at a repeated token, and says so', async () => {
    let n = 0;
    mine.messages.mockImplementation(async () => {
      n += 1;
      return {
        chunk: Array.from({ length: 250 }, (_, i) =>
          message(`$${n}-${i}`, 'x'),
        ),
        end: `t${n}`,
      };
    });
    expect(await run()).toMatchObject({ data: { truncated: true } });
    expect(mine.messages).toHaveBeenCalledTimes(4);
    mine.messages.mockReset();
    mine.messages.mockResolvedValue({ chunk: [], end: 'same' });
    expect(await run()).toMatchObject({ data: { truncated: true, items: [] } });
    expect(mine.messages).toHaveBeenCalledTimes(2);
  });
});
