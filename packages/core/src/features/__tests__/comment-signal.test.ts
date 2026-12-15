import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_r: unknown, ...a: unknown[]) => findSpace(...a),
}));
const decide = vi.fn();
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: (...a: unknown[]) => decide(...a),
}));
const findRoom = vi.fn();
const bindings = vi.fn();
const creatorAccount = vi.fn();
vi.mock('../../data-access/signal-discussions', () => ({
  findSignalRoom: (_r: unknown, ...a: unknown[]) => findRoom(...a),
  findPersonMatrixAccount: (_r: unknown, ...a: unknown[]) =>
    creatorAccount(...a),
  findRoomBindings: (_r: unknown, ...a: unknown[]) => bindings(...a),
}));
const openPerson = vi.fn();
const openBot = vi.fn();
const join = vi.fn();
vi.mock('../../data-access/person-matrix', async () => ({
  MatrixRequestError: (await import('../../matrix/server/room-session'))
    .MatrixRequestError,
  openPersonMatrix: (_r: unknown, ...a: unknown[]) => openPerson(...a),
  openBotMatrix: () => openBot(),
  joinPersonToRoom: (...a: unknown[]) => join(...a),
}));
const roster = vi.fn();
vi.mock('../../access/chain-reads', () => ({
  readSpaceRoster: (...a: unknown[]) => roster(...a),
}));
const peopleRows = vi.fn();
vi.mock('../../data-access/members', () => ({
  findPeopleByAddresses: (_r: unknown, ...a: unknown[]) => peopleRows(...a),
}));
const ensure = vi.fn();
vi.mock('../signal-discussion/ensure-room', () => ({
  ensureSignalRoom: (_r: unknown, ...a: unknown[]) => ensure(...a),
}));

import { commentSignal } from '../comment-signal';
import { MatrixRequestError } from '../../matrix/server/room-session';
import { stripMatrixReplyFallback } from '../../matrix/rich-reply';
import { mcpClientOrigin } from '../../origin';

/** Any channel: the data modules are faked, so the id only has to be present. */
const TEST_CHANNEL_ID = 'test-channel';

const ROOM = '!room:matrix.example';
const ME = '@prod_privy_did_privy_me:matrix.example';
const ANA = '@prod_privy_did_privy_ana:matrix.example';
const ANNA = '@prod_privy_did_privy_anna:matrix.example';
const BOT = '@hypha_bot_prod:matrix.hypha.earth';
const NOW = 1_700_000_000_000;

const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    // As the real caller has it: `mapToDomainPerson` never sets `sub` (#790), so a feature must
    // look the person up by `id`.
    person: { id: 7 },
    address: '0x00000000000000000000000000000000000000aa',
    via: {
      clientId: 'https://client.example/meta.json',
      scopes: ['spaces:read', 'signals:write'],
      spaceGrants: null,
      clientName: 'Example AI',
    },
    ...over,
  } as never);
const origin = mcpClientOrigin({
  clientId: 'https://client.example/meta.json',
  clientName: 'Example AI',
});
const take = vi.fn();
const run = (input: Record<string, unknown> = {}, c = caller()) =>
  commentSignal(
    {
      spaceSlug: 'alpha',
      signalSlug: 'coh-1',
      text: 'I agree',
      ...input,
    } as never,
    { actor: c, origin, channelId: TEST_CHANNEL_ID },
    { rateLimiter: { take }, environment: 'production', now: () => NOW },
  );

const message = (
  id: string,
  body: string,
  sender = ANA,
  over: Record<string, unknown> = {},
) => ({
  type: 'm.room.message',
  event_id: id,
  sender,
  origin_server_ts: NOW - 60_000,
  content: { msgtype: 'm.text', body },
  ...over,
});
const session = (over: Record<string, unknown> = {}) => ({
  whoAmI: vi.fn(),
  membership: vi.fn<[string, string], Promise<string | null>>(
    async () => 'join',
  ),
  roomType: vi.fn(async () => 'io.hypha.room.signal' as string | null),
  messages: vi.fn<
    [string, { limit: number; from?: string; senders?: string[] }],
    Promise<{ chunk: unknown[]; end: string | null }>
  >(async () => ({
    chunk: [message('$1', 'first')] as unknown[],
    end: null as string | null,
  })),
  event: vi.fn(async () => null as unknown),
  send: vi.fn<[string, string, Record<string, unknown>], Promise<string>>(
    async () => '$sent',
  ),
  invite: vi.fn(),
  joinAs: vi.fn(),
  ...over,
});
let mine: ReturnType<typeof session>;
let bot: ReturnType<typeof session>;
const linked = (s = mine) => ({
  matrixUserIds: [ME],
  session: { kind: 'ok', matrixUserId: ME, session: s },
});
const outside = () => {
  mine.membership.mockRejectedValue(new MatrixRequestError(403, 'M_FORBIDDEN'));
};
const nothingSent = () => {
  expect(mine.send).not.toHaveBeenCalled();
  expect(bot.send).not.toHaveBeenCalled();
  expect(join).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mine = session();
  bot = session({
    membership: vi.fn(async (_r: string, id: string) =>
      id === BOT ? 'join' : null,
    ),
  });
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ ok: true });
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
  join.mockResolvedValue(true);
  take.mockResolvedValue({ ok: true });
  roster.mockResolvedValue({
    members: ['0x1', '0x2', '0x3'],
    delegates: [],
    delegatesComplete: true,
  });
  const person = (id: number, slug: string, name: string, address: string) => ({
    id,
    address,
    slug,
    name,
    surname: null,
    nickname: null,
  });
  peopleRows.mockResolvedValue([
    person(7, 'me', 'Me Myself', '0x1'),
    person(8, 'anna', 'Anna Lopez', '0x2'),
    person(9, 'bob', 'Bob Ray', '0x3'),
  ]);
  creatorAccount.mockImplementation(
    async ({ personId }: { personId: number }) =>
      (({ 7: ME, 8: ANNA, 9: null } as Record<number, string | null>)[
        personId
      ] ?? null),
  );
});

describe('commentSignal', () => {
  it('sends one plain message as the person, mentioning nobody, with the neutral mark', async () => {
    const r = await run({ text: `  hello ${ANA}  ` });
    expect(mine.send).toHaveBeenCalledTimes(1);
    const [room, txn, content] = mine.send.mock.calls[0]!;
    expect(room).toBe(ROOM);
    expect(txn).toMatch(/^hypha\.mcp\.[0-9a-f]{40}$/);
    expect(content).toEqual({
      msgtype: 'm.text',
      body: `hello ${ANA}`,
      'm.mentions': {},
      'org.hypha.origin': { kind: 'mcp_client' },
    });
    expect(take).toHaveBeenCalledWith('signals.comment:test-channel:7');
    expect(join).not.toHaveBeenCalled();
    expect(openBot).not.toHaveBeenCalled();
    expect(r).toEqual({
      ok: true,
      data: {
        spaceId: 5,
        signalId: 1,
        spaceSlug: 'alpha',
        signalSlug: 'coh-1',
        messageId: '$sent',
        duplicate: false,
        joined: false,
        started: false,
      },
    });
    expect(ensure).not.toHaveBeenCalled();
  });

  it('asks the write rule for signals:write', async () => {
    await run();
    expect(decide.mock.calls[0]![2]).toEqual({ scope: 'signals:write' });
  });

  it('a person who is not in the room is added, then the message is sent as them', async () => {
    outside();
    const r = await run();
    expect(join).toHaveBeenCalledWith({
      roomId: ROOM,
      matrixUserId: ME,
      bot,
    });
    expect(join.mock.invocationCallOrder[0]!).toBeLessThan(
      mine.send.mock.invocationCallOrder[0]!,
    );
    expect(bot.send).not.toHaveBeenCalled();
    expect(r).toMatchObject({ ok: true, data: { joined: true } });
  });

  it('a join that no bot may make refuses', async () => {
    outside();
    join.mockResolvedValue(false);
    expect(await run()).toMatchObject({ field: 'not_joined' });
    expect(mine.send).not.toHaveBeenCalled();
  });

  it.each(['leave', 'ban'])(
    'a person whose membership is "%s" is not added back',
    async (membership) => {
      outside();
      bot.membership.mockImplementation(async (_r: string, id: string) =>
        id === BOT ? 'join' : membership,
      );
      expect(await run()).toMatchObject({ field: 'removed' });
      nothingSent();
    },
  );

  it('nobody is added to a room that is not marked as a signal room', async () => {
    outside();
    bot.roomType.mockResolvedValue(null);
    expect(await run()).toMatchObject({ field: 'not_joined' });
    nothingSent();
  });

  it('a room of another kind is refused even for someone in it', async () => {
    mine.roomType.mockResolvedValue('io.hypha.room.dm');
    expect(await run()).toMatchObject({ field: 'room' });
    nothingSent();
  });

  it('a room that is another signal’s is refused', async () => {
    bindings.mockResolvedValue({
      signalIds: [2],
      sectionIds: [],
      elsewhere: false,
    });
    expect(await run()).toMatchObject({ field: 'room' });
    nothingSent();
  });

  it('a room that a compass section points at is refused', async () => {
    bindings.mockResolvedValue({
      signalIds: [1],
      sectionIds: [9],
      elsewhere: false,
    });
    expect(await run()).toMatchObject({ field: 'room' });
    nothingSent();
  });
});

describe('commentSignal: who the account is looked up for', () => {
  it('by person id: the caller carries no account id, and none is passed on', async () => {
    await run();
    expect(openPerson).toHaveBeenCalled();
    for (const [arg] of openPerson.mock.calls) {
      expect(arg).toMatchObject({ personId: 7 });
      expect(arg).not.toHaveProperty('sub');
    }
  });
});

describe('commentSignal: refusals', () => {
  it('no usable Matrix account', async () => {
    openPerson.mockResolvedValue({
      matrixUserIds: [],
      session: { kind: 'not_linked', why: 'no_account' },
    });
    expect(await run()).toMatchObject({
      code: 'discussion_unavailable',
      field: 'not_linked',
      reason: 'no_account',
    });
    nothingSent();
    expect(take).not.toHaveBeenCalled();
  });

  it('archived, other space', async () => {
    const row = { id: 1, slug: 'coh-1', archived: false, roomId: null };
    findRoom.mockResolvedValueOnce({ ...row, roomId: ROOM, archived: true });
    expect(await run()).toMatchObject({ code: 'archived' });
    findRoom.mockResolvedValueOnce(null);
    expect(await run()).toMatchObject({ code: 'not_found' });
    findSpace.mockResolvedValueOnce(null);
    expect(await run()).toMatchObject({ code: 'not_found' });
    expect(openPerson).not.toHaveBeenCalled();
    nothingSent();
  });

  it('the write rule’s refusal is returned as it is, before anything is read', async () => {
    decide.mockResolvedValue({ ok: false, code: 'forbidden' });
    expect(await run()).toEqual({ ok: false, code: 'forbidden' });
    expect(findRoom).not.toHaveBeenCalled();
    nothingSent();
  });

  it('a caller without a client, or with another origin, is refused', async () => {
    expect(await run({}, caller({ via: undefined }))).toMatchObject({
      code: 'unauthenticated',
    });
    const r = await commentSignal(
      { spaceSlug: 'alpha', signalSlug: 'coh-1', text: 'x' },
      {
        actor: caller(),
        origin: mcpClientOrigin({ clientId: 'other', clientName: null }),
        channelId: TEST_CHANNEL_ID,
      },
      { rateLimiter: { take }, environment: 'production' },
    );
    expect(r).toMatchObject({ code: 'forbidden' });
    expect(findSpace).not.toHaveBeenCalled();
  });

  it.each([
    ['text', { text: '   ' }],
    ['text', { text: 'x'.repeat(4001) }],
    ['replyTo', { replyTo: '' }],
  ])('invalid %s', async (field, input) => {
    expect(await run(input)).toMatchObject({ code: 'invalid_input', field });
    expect(findSpace).not.toHaveBeenCalled();
  });

  it('a field that is not listed refuses the call', async () => {
    expect(await run({ mentions: ['x'] })).toMatchObject({
      code: 'invalid_input',
    });
    nothingSent();
  });

  it('over the budget: nothing is sent and nobody is added', async () => {
    outside();
    take.mockResolvedValue({ ok: false, retryAfterSeconds: 42 });
    expect(await run()).toMatchObject({
      code: 'rate_limited',
      retryAfterSeconds: 42,
    });
    nothingSent();
  });
});

describe('commentSignal: replies', () => {
  it('replies with the quote the app’s own replies carry', async () => {
    expect((await run({ replyTo: '$1' })).ok).toBe(true);
    expect(mine.event).not.toHaveBeenCalled();
    expect(mine.send.mock.calls[0]![2]).toMatchObject({
      body: `> <${ANA}> first\n\nI agree`,
      'm.mentions': {},
      'm.relates_to': { 'm.in_reply_to': { event_id: '$1' } },
    });
    expect(mine.send.mock.calls[0]![2]).not.toHaveProperty('formatted_body');
  });

  it('a quote the person wrote survives, is shown as sent, and is found as a duplicate', async () => {
    const text = '> Cost estimate\n\nI agree';
    await run({ text, replyTo: '$1' });
    const content = mine.send.mock.calls[0]![2];
    expect(stripMatrixReplyFallback(String(content.body))).toBe(text);
    mine.send.mockClear();
    mine.messages.mockResolvedValue({
      chunk: [message('$8', '', ME, { content }), message('$1', 'first')],
      end: null,
    });
    expect(await run({ text, replyTo: '$1' })).toMatchObject({
      data: { duplicate: true, messageId: '$8' },
    });
    expect(mine.send).not.toHaveBeenCalled();
  });

  it('looks an older message up; one that is gone, deleted or not a message is refused', async () => {
    mine.event.mockResolvedValueOnce(message('$old', 'older'));
    expect((await run({ replyTo: '$old' })).ok).toBe(true);
    expect(mine.event).toHaveBeenCalledWith(ROOM, '$old');
    mine.send.mockClear();
    for (const event of [
      null,
      message('$old', 'x', ANA, { unsigned: { redacted_because: {} } }),
      { type: 'm.room.member', event_id: '$old', sender: ANA, content: {} },
      message('$other', 'x'),
    ]) {
      mine.event.mockResolvedValueOnce(event);
      expect(await run({ replyTo: '$old' })).toMatchObject({
        code: 'invalid_input',
        field: 'replyTo',
      });
    }
    nothingSent();
  });

  it('a refused reply adds nobody to the room', async () => {
    outside();
    expect(await run({ replyTo: '$nope' })).toMatchObject({ field: 'replyTo' });
    expect(bot.event).toHaveBeenCalledWith(ROOM, '$nope');
    nothingSent();
  });
});

describe('commentSignal: duplicates', () => {
  const recent = (...chunk: unknown[]) =>
    mine.messages.mockResolvedValue({ chunk, end: null });

  it('the same text of the same person within 10 minutes is not sent again', async () => {
    recent(message('$9', 'x'), message('$8', ' I  AGREE ', ME));
    expect(await run()).toMatchObject({
      ok: true,
      data: { messageId: '$8', duplicate: true, joined: false },
    });
    nothingSent();
  });

  it.each([
    ['someone else’s', message('$8', 'I agree', ANA)],
    [
      'an older',
      message('$8', 'I agree', ME, { origin_server_ts: NOW - 600_000 }),
    ],
    [
      'a deleted',
      message('$8', 'I agree', ME, { unsigned: { redacted_because: {} } }),
    ],
    [
      'a reply to another message with the',
      message('$8', 'x', ME, {
        content: {
          msgtype: 'm.text',
          body: 'I agree',
          'm.relates_to': { 'm.in_reply_to': { event_id: '$1' } },
        },
      }),
    ],
  ])('%s same text is not a duplicate', async (_name, event) => {
    recent(event);
    expect(await run()).toMatchObject({ data: { duplicate: false } });
    expect(mine.send).toHaveBeenCalledTimes(1);
  });

  it('finds the person’s own message behind any number of others', async () => {
    mine.messages.mockImplementation(async (_room, { senders }) => ({
      chunk: senders
        ? [message('$mine', 'I agree', ME)]
        : Array.from({ length: 100 }, (_, n) => message(`$n${n}`, 'noise')),
      end: senders ? null : 'more',
    }));
    expect(await run()).toMatchObject({
      data: { duplicate: true, messageId: '$mine' },
    });
    expect(mine.messages.mock.calls.map((c) => c[1])).toEqual([
      { limit: 100 },
      { limit: 500, senders: [ME] },
    ]);
    nothingSent();
  });

  it('follows an empty page with more to come', async () => {
    mine.messages.mockImplementation(async (_room, { senders, from }) => ({
      chunk: senders && from ? [message('$mine', 'I agree', ME)] : [],
      end: senders && !from ? 't1' : null,
    }));
    expect(await run()).toMatchObject({
      data: { duplicate: true, messageId: '$mine' },
    });
    expect(mine.messages.mock.calls.map((c) => c[1])).toEqual([
      { limit: 100 },
      { limit: 500, senders: [ME] },
      { limit: 500, senders: [ME], from: 't1' },
    ]);
  });

  it('asks a fixed number of times, then sends', async () => {
    let n = 0;
    mine.messages.mockImplementation(async (_room, { senders }) => {
      if (senders) n += 1;
      return { chunk: [], end: `t${n}` };
    });
    expect(await run()).toMatchObject({ data: { duplicate: false } });
    expect(n).toBe(3);
    expect(mine.send).toHaveBeenCalledTimes(1);
  });

  it('an ignored filter neither invents a duplicate nor refuses the comment', async () => {
    mine.messages.mockResolvedValue({
      chunk: [message('$a', 'I agree', ANA)],
      end: 'more',
    });
    expect(await run()).toMatchObject({ data: { duplicate: false } });
    expect(mine.send).toHaveBeenCalledTimes(1);
  });

  it('parallel identical sends share a transaction id; another text, reply or room state does not', async () => {
    const txn = async (input: Record<string, unknown> = {}) => {
      mine.send.mockClear();
      await run(input);
      return mine.send.mock.calls[0]![1];
    };
    const first = await txn();
    expect(await txn()).toBe(first);
    expect(await txn({ text: 'I agree!' })).not.toBe(first);
    expect(await txn({ replyTo: '$1' })).not.toBe(first);
    recent(message('$2', 'newer'), message('$1', 'first'));
    expect(await txn()).not.toBe(first);
  });
});

describe('commentSignal: Matrix failures', () => {
  const failing = (status: number, retry: number | null = null) =>
    mine.send.mockRejectedValue(
      new MatrixRequestError(status, 'M_TEST', retry),
    );

  it.each([
    [401, 'not_linked'],
    [403, 'send_refused'],
    [0, 'send_unknown'],
    [502, 'send_unknown'],
  ])('a send that ends with %i is %s', async (status, field) => {
    failing(status);
    expect(await run()).toMatchObject({
      code: 'discussion_unavailable',
      field,
    });
  });

  it.each([
    [401, 'session_failed'],
    [403, 'send_refused'],
    [0, 'send_unknown'],
  ])('a send that ends with %i says why: %s', async (status, reason) => {
    failing(status);
    expect(await run()).toMatchObject({ reason });
  });

  it('the homeserver’s own limit becomes a rate limit with its wait', async () => {
    failing(429, 2500);
    expect(await run()).toMatchObject({
      code: 'rate_limited',
      retryAfterSeconds: 3,
    });
  });

  it('Matrix down before the send: unavailable, nothing sent, nothing private in the log', async () => {
    openPerson.mockRejectedValue(new MatrixRequestError(0, null));
    expect(await run({ text: 'secret words' })).toMatchObject({
      code: 'access_check_failed',
    });
    nothingSent();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(
      /secret words|matrix\.example|privy/,
    );
  });
});

describe('commentSignal: a signal without a discussion (#2610 batch 4a)', () => {
  const NEW_ROOM = '!new:matrix.example';
  const noRoom = (over: Record<string, unknown> = {}) =>
    findRoom.mockResolvedValue({
      id: 1,
      slug: 'coh-1',
      title: 'Water',
      creatorId: 99,
      archived: false,
      roomId: null,
      ...over,
    });
  beforeEach(() => {
    noRoom();
    ensure.mockResolvedValue({
      kind: 'ready',
      roomId: NEW_ROOM,
      bot,
    });
    // The new room: the bot is in it, the person is not yet.
    mine.membership.mockRejectedValue(
      new MatrixRequestError(403, 'M_FORBIDDEN'),
    );
    bot.messages.mockResolvedValue({ chunk: [], end: null });
  });

  it('the first comment starts the discussion, adds the person and sends', async () => {
    noRoom({ creatorId: null });
    const r = await run();
    expect(ensure).toHaveBeenCalledWith({
      signal: { id: 1, title: 'Water' },
      spaceId: 5,
      admin: null,
    });
    expect(creatorAccount).not.toHaveBeenCalled();
    expect(bindings).toHaveBeenCalledWith({ roomId: NEW_ROOM });
    expect(join).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: NEW_ROOM, matrixUserId: ME }),
    );
    expect(mine.send.mock.calls[0]![0]).toBe(NEW_ROOM);
    expect(take).toHaveBeenCalledTimes(1);
    // The new room holds nobody and no message: the person is opened once, nothing is read.
    expect(openPerson).toHaveBeenCalledTimes(1);
    expect(openBot).not.toHaveBeenCalled();
    expect(bot.messages).not.toHaveBeenCalled();
    expect(mine.messages).not.toHaveBeenCalled();
    expect(r).toMatchObject({
      ok: true,
      data: { started: true, joined: true, duplicate: false },
    });
  });

  it('the signal’s creator gets full rights in the room they start', async () => {
    noRoom({ creatorId: 7 });
    await run();
    expect(ensure.mock.calls[0]![0]).toMatchObject({ admin: ME });
    expect(creatorAccount).not.toHaveBeenCalled();
  });

  it('the signal’s creator gets full rights when someone else starts the discussion', async () => {
    creatorAccount.mockResolvedValue(ANA);
    await run();
    expect(creatorAccount).toHaveBeenCalledWith({
      personId: 99,
      environment: 'production',
    });
    await expect(ensure.mock.calls[0]![0].admin).resolves.toBe(ANA);
  });

  it('a room linked by someone else meanwhile is used, not started here', async () => {
    ensure.mockResolvedValue({
      kind: 'ready',
      roomId: NEW_ROOM,
      bot: null,
    });
    const r = await run();
    expect(mine.send.mock.calls[0]![0]).toBe(NEW_ROOM);
    // Someone else's room: the usual room checks and reads run.
    expect(openBot).toHaveBeenCalledTimes(1);
    expect(bot.messages).toHaveBeenCalled();
    expect(r).toMatchObject({ ok: true, data: { started: false } });
  });

  it('a discussion that cannot be started: nothing sent, the slot is spent', async () => {
    ensure.mockResolvedValue({ kind: 'not_ready' });
    expect(await run()).toMatchObject({
      code: 'discussion_unavailable',
      field: 'not_started',
    });
    nothingSent();
    expect(take).toHaveBeenCalledTimes(1);
  });

  it('a refused comment starts nothing', async () => {
    take.mockResolvedValueOnce({ ok: false, retryAfterSeconds: 5 });
    expect(await run()).toMatchObject({ code: 'rate_limited' });
    openPerson.mockResolvedValueOnce({
      matrixUserIds: [],
      session: { kind: 'not_linked', why: 'wrong_environment' },
    });
    expect(await run()).toMatchObject({
      field: 'not_linked',
      reason: 'wrong_environment',
    });
    decide.mockResolvedValueOnce({ ok: false, code: 'forbidden' });
    expect(await run()).toMatchObject({ code: 'forbidden' });
    noRoom({ archived: true });
    expect(await run()).toMatchObject({ code: 'archived' });
    expect(ensure).not.toHaveBeenCalled();
    nothingSent();
  });

  it('a reply on a signal without a discussion is refused before anything else', async () => {
    expect(await run({ replyTo: '$1' })).toMatchObject({
      code: 'invalid_input',
      field: 'replyTo',
    });
    expect(openPerson).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
    expect(ensure).not.toHaveBeenCalled();
  });

  it('the started room still passes the room checks', async () => {
    bindings.mockResolvedValue({
      signalIds: [1, 2],
      sectionIds: [],
      elsewhere: false,
    });
    expect(await run()).toMatchObject({ field: 'room' });
    nothingSent();
  });

  it('a failure after the room was started names it for the audit line', async () => {
    const startedDiscussion = { spaceId: 5, signalId: 1 };
    join.mockResolvedValueOnce(false);
    expect(await run()).toMatchObject({
      field: 'not_joined',
      startedDiscussion,
    });
    join.mockRejectedValueOnce(new MatrixRequestError(500, 'M_UNKNOWN'));
    expect(await run()).toMatchObject({
      code: 'access_check_failed',
      startedDiscussion,
    });
  });

  it('a failure that started nothing names no discussion', async () => {
    join.mockResolvedValueOnce(false);
    ensure.mockResolvedValueOnce({
      kind: 'ready',
      roomId: NEW_ROOM,
      bot: null,
    });
    const r = await run();
    expect(r).toMatchObject({ ok: false });
    expect(r).not.toHaveProperty('startedDiscussion');
    ensure.mockResolvedValueOnce({ kind: 'not_ready' });
    expect(await run()).not.toHaveProperty('startedDiscussion');
  });
});

describe('commentSignal with mention (#2873)', () => {
  it('adds the named person, opens the text with their id and names them in m.mentions', async () => {
    const r = await run({ text: 'Can you check this?', mention: ['anna'] });
    expect(join).toHaveBeenCalledWith({
      roomId: ROOM,
      matrixUserId: ANNA,
      bot: expect.anything(),
    });
    const [, , content] = mine.send.mock.calls[0]!;
    expect(content).toEqual({
      msgtype: 'm.text',
      body: `${ANNA}\n\nCan you check this?`,
      'm.mentions': { user_ids: [ANNA] },
      'org.hypha.origin': { kind: 'mcp_client' },
    });
    expect(take).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({
      ok: true,
      data: { mention: { mentioned: ['Anna Lopez'], notMentioned: [] } },
    });
  });

  it('the person may name themselves: their id is in the text and in m.mentions, and nobody joins them', async () => {
    const r = await run({ mention: ['me', 'anna'] });
    expect(mine.send.mock.calls[0]![2]).toMatchObject({
      body: `${ME} ${ANNA}\n\nI agree`,
      'm.mentions': { user_ids: [ME, ANNA] },
    });
    expect(join).not.toHaveBeenCalledWith(
      expect.objectContaining({ matrixUserId: ME }),
    );
    expect(r).toMatchObject({
      ok: true,
      data: { mention: { mentioned: ['Me Myself', 'Anna Lopez'] } },
    });
  });

  it('a person without a chat account is named, and the comment mentions the others', async () => {
    const r = await run({ mention: ['anna', 'bob'] });
    expect(mine.send.mock.calls[0]![2]).toMatchObject({
      body: `${ANNA}\n\nI agree`,
    });
    expect(r).toMatchObject({
      ok: true,
      data: {
        mention: {
          mentioned: ['Anna Lopez'],
          notMentioned: [{ name: 'Bob Ray', reason: 'no_chat_account' }],
        },
      },
    });
  });

  it('a person who cannot be added is left out of the mentions; the comment still goes', async () => {
    join.mockResolvedValue(false);
    const r = await run({ mention: ['anna'] });
    expect(mine.send.mock.calls[0]![2]).toMatchObject({
      body: 'I agree',
      'm.mentions': {},
    });
    expect(r).toMatchObject({
      ok: true,
      data: {
        mention: {
          mentioned: [],
          notMentioned: [{ name: 'Anna Lopez', reason: 'not_added' }],
        },
      },
    });
  });

  it('a reply keeps its quote and carries the mentions in the new text', async () => {
    mine.event.mockResolvedValue(message('$1', 'first'));
    await run({ replyTo: '$1', mention: ['anna'] });
    const [, , content] = mine.send.mock.calls[0]!;
    expect(content['m.mentions']).toEqual({ user_ids: [ANNA] });
    expect(content['m.relates_to']).toEqual({
      'm.in_reply_to': { event_id: '$1' },
    });
    expect(stripMatrixReplyFallback(content.body as string)).toBe(
      `${ANNA}\n\nI agree`,
    );
  });

  it('the same text to the same people within the window is a duplicate and sends nothing', async () => {
    mine.messages.mockResolvedValue({
      chunk: [message('$old', `${ANNA}\n\nI agree`, ME)],
      end: null,
    });
    const r = await run({ mention: ['anna'] });
    expect(r).toMatchObject({
      ok: true,
      data: {
        duplicate: true,
        messageId: '$old',
        mention: { mentioned: ['Anna Lopez'] },
      },
    });
    expect(mine.send).not.toHaveBeenCalled();
    expect(join).not.toHaveBeenCalled();
  });

  it('a retry after a person could not be added is still a duplicate, whatever the order of the names', async () => {
    mine.messages.mockResolvedValue({
      chunk: [
        message(
          '$old',
          `${ANNA}

I agree`,
          ME,
        ),
      ],
      end: null,
    });
    // bob has no chat account: the earlier message could only name anna
    const r = await run({ mention: ['bob', 'anna'] });
    expect(r).toMatchObject({
      ok: true,
      data: { duplicate: true, messageId: '$old' },
    });
    expect(mine.send).not.toHaveBeenCalled();
    expect(join).not.toHaveBeenCalled();
  });

  it('a repeat that names more people than the earlier message reports only the ones it tagged', async () => {
    mine.messages.mockResolvedValue({
      chunk: [
        message(
          '$old',
          `${ANNA}

I agree`,
          ME,
        ),
      ],
      end: null,
    });
    const r = await run({ mention: ['anna', 'me'] });
    expect(r).toMatchObject({
      ok: true,
      data: {
        duplicate: true,
        mention: {
          mentioned: ['Anna Lopez'],
          notMentioned: [{ name: 'Me Myself', reason: 'not_added' }],
        },
      },
    });
    expect(mine.send).not.toHaveBeenCalled();
  });

  it('text equal to what an earlier mention comment sent is a duplicate: the readers see the same message', async () => {
    mine.messages.mockResolvedValue({
      chunk: [message('$old', `${ANNA}\n\nI agree`, ME)],
      end: null,
    });
    const r = await run({ text: `${ANNA}\n\nI agree` });
    expect(r).toMatchObject({
      ok: true,
      data: { duplicate: true, messageId: '$old' },
    });
    expect(mine.send).not.toHaveBeenCalled();
  });

  it('a repeat with nobody named is a duplicate even when the text starts with an id', async () => {
    mine.messages.mockResolvedValue({
      chunk: [
        message(
          '$old',
          `${ANNA}

I agree`,
          ME,
        ),
      ],
      end: null,
    });
    const r = await run({
      text: `${ANNA}

I agree`,
    });
    expect(r).toMatchObject({
      ok: true,
      data: { duplicate: true, messageId: '$old' },
    });
    expect(mine.send).not.toHaveBeenCalled();
  });

  it('the same text with someone the earlier message did not name is a new comment', async () => {
    mine.messages.mockResolvedValue({
      chunk: [
        message(
          '$old',
          `${ANNA} ${ME}

I agree`,
          ME,
        ),
      ],
      end: null,
    });
    const r = await run({ mention: ['anna'] });
    expect(r).toMatchObject({ ok: true, data: { duplicate: false } });
  });

  it('the same text to other people is a new comment', async () => {
    mine.messages.mockResolvedValue({
      chunk: [message('$old', 'I agree', ME)],
      end: null,
    });
    const r = await run({ mention: ['anna'] });
    expect(r).toMatchObject({ ok: true, data: { duplicate: false } });
    expect(mine.send).toHaveBeenCalledTimes(1);
  });

  it('a handle that is no member refuses the whole call before any join, send or budget', async () => {
    const r = await run({ mention: ['anna', 'nobody'] });
    expect(r).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'mention',
    });
    expect(take).not.toHaveBeenCalled();
    nothingSent();
  });

  it('more than 10 people is refused', async () => {
    const eleven = Array.from({ length: 11 }, (_, i) => `p${i}`);
    expect(await run({ mention: eleven })).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'mention',
    });
    nothingSent();
  });

  it('a comment that starts the discussion adds the named people to the new room', async () => {
    findRoom.mockResolvedValue({
      id: 1,
      slug: 'coh-1',
      archived: false,
      roomId: null,
      creatorId: 7,
    });
    ensure.mockResolvedValue({ kind: 'ready', roomId: ROOM, bot });
    const r = await run({ mention: ['anna'] });
    expect(join).toHaveBeenCalledWith({
      roomId: ROOM,
      matrixUserId: ANNA,
      bot,
    });
    expect(r).toMatchObject({
      ok: true,
      data: { started: true, mention: { mentioned: ['Anna Lopez'] } },
    });
  });

  it('without mention the answer has no mention field and nothing is read from the chain', async () => {
    const r = await run();
    expect((r as { data: object }).data).not.toHaveProperty('mention');
    expect(roster).not.toHaveBeenCalled();
  });

  it('no id of any kind is in the answer', async () => {
    const r = await run({ mention: ['me', 'anna', 'bob'] });
    expect(JSON.stringify((r as { data: object }).data)).not.toMatch(
      /privy|@[a-z_]+:|0x[0-9a-f]/i,
    );
  });
});
