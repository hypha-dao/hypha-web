import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_request: unknown, ...a: unknown[]) =>
    findSpace(...a),
}));
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: vi.fn(async () => ({ ok: true })),
}));
const store = vi.fn();
vi.mock('../../data-access/signals', () => ({
  UnknownBoardError: class UnknownBoardError extends Error {},
  createSignalUnlessDuplicate: (...a: unknown[]) => store(...a),
  readSignalWorkflowConfig: vi.fn(),
  findSignalsInSpace: vi.fn(),
  castSignalVote: vi.fn(),
  removeSignalVote: vi.fn(),
  selectSignalUpvotes: vi.fn(),
}));
vi.mock('../../coherence/server/web3/get-member-voting-power', () => ({
  getMemberVotingPower: vi.fn(),
}));
const findRoom = vi.fn();
const account = vi.fn();
vi.mock('../../data-access/signal-discussions', () => ({
  findSignalRoom: (_r: unknown, ...a: unknown[]) => findRoom(...a),
  findPersonMatrixAccount: (_r: unknown, ...a: unknown[]) => account(...a),
}));
const ensure = vi.fn();
vi.mock('../signal-discussion/ensure-room', () => ({
  ensureSignalRoom: (_r: unknown, ...a: unknown[]) => ensure(...a),
}));
const roster = vi.fn();
vi.mock('../../access/chain-reads', () => ({
  readSpaceRoster: (...a: unknown[]) => roster(...a),
}));
const people = vi.fn();
vi.mock('../../data-access/members', () => ({
  findPeopleByAddresses: (_r: unknown, ...a: unknown[]) => people(...a),
}));
const openPerson = vi.fn();
const joinPerson = vi.fn();
const openBot = vi.fn();
vi.mock('../../data-access/person-matrix', () => ({
  MatrixRequestError: class MatrixRequestError extends Error {},
  openPersonMatrix: (_r: unknown, ...a: unknown[]) => openPerson(...a),
  joinPersonToRoom: (...a: unknown[]) => joinPerson(...a),
  openBotMatrix: (...a: unknown[]) => openBot(...a),
}));

import { createSignal } from '../create-signal';
import { mcpClientOrigin } from '../../origin';

const ME = '@dev_privy_me:hs';
const ANNA = '@dev_privy_anna:hs';
const BOB = '@dev_privy_bob:hs';

const caller = () =>
  ({
    kind: 'user',
    person: { id: 7 },
    address: '0x1',
    via: {
      clientId: 'https://client.example/meta.json',
      scopes: ['spaces:read', 'signals:write'],
      spaceGrants: null,
      clientName: 'Example AI',
    },
  } as never);
const ctx = () => ({
  actor: caller(),
  origin: mcpClientOrigin({
    clientId: 'https://client.example/meta.json',
    clientName: 'Example AI',
  }),
});
const input = {
  spaceSlug: 'alpha',
  type: 'Need' as const,
  title: 'Water',
  description: 'The well is dry.',
};
const take = vi.fn();
const send = vi.fn();
const botSession = { kind: 'bot' };
const deps = (): {
  rateLimiter: { take: typeof take };
  discussion: {
    environment: string | null;
    keepAlive?: (work: Promise<unknown>) => void;
  };
} => ({
  rateLimiter: { take },
  discussion: { environment: 'production' },
});
const run = (extra: Record<string, unknown>, d = deps()) =>
  createSignal({ ...input, ...extra } as never, ctx() as never, d);

const row = (id: number, slug: string, name: string, address: string) => ({
  id,
  address,
  slug,
  name,
  surname: null,
  nickname: null,
});
const accounts: Record<number, string | null> = {
  7: ME,
  8: ANNA,
  9: BOB,
};

beforeEach(() => {
  vi.clearAllMocks();
  findRoom.mockResolvedValue(null);
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  take.mockReturnValue({ ok: true });
  store.mockImplementation(async (_c, signal) => ({
    duplicate: false,
    signal: {
      id: 99,
      slug: 'coh-abcd1234',
      type: signal.type,
      title: signal.title,
      description: signal.description,
      tags: [],
      createdAt: new Date('2026-12-03T10:00:00Z'),
      origin: { kind: 'mcp_client', clientLabel: 'Example AI' },
      board: 'general',
    },
  }));
  ensure.mockResolvedValue({
    kind: 'ready',
    roomId: '!room:hs',
    bot: botSession,
    joinedAdmin: true,
  });
  roster.mockResolvedValue({
    members: ['0x1', '0x2', '0x3'],
    delegates: [],
    delegatesComplete: true,
  });
  people.mockResolvedValue([
    row(7, 'me', 'Me Myself', '0x1'),
    row(8, 'anna', 'Anna Lopez', '0x2'),
    row(9, 'bob', 'Bob Ray', '0x3'),
  ]);
  account.mockImplementation(
    async ({ personId }: { personId: number }) => accounts[personId] ?? null,
  );
  openPerson.mockResolvedValue({
    matrixUserIds: [ME],
    session: { kind: 'ok', matrixUserId: ME, session: { send } },
  });
  joinPerson.mockResolvedValue(true);
  openBot.mockResolvedValue({ matrixUserId: '@bot:hs', session: botSession });
  send.mockResolvedValue('$sent');
});

describe('createSignal with mention (#2873)', () => {
  it('adds the named people to the room and posts one message, as the creator, with their ids as the body and in m.mentions', async () => {
    const r = await run({ mention: ['anna', 'bob'] });
    expect(r).toMatchObject({
      ok: true,
      data: {
        discussion: 'ready',
        mention: { mentioned: ['Anna Lopez', 'Bob Ray'], notMentioned: [] },
      },
    });
    expect(joinPerson).toHaveBeenCalledWith({
      roomId: '!room:hs',
      matrixUserId: ANNA,
      bot: botSession,
    });
    expect(joinPerson).toHaveBeenCalledWith({
      roomId: '!room:hs',
      matrixUserId: BOB,
      bot: botSession,
    });
    expect(send).toHaveBeenCalledTimes(1);
    const [roomId, txn, content] = send.mock.calls[0]!;
    expect(roomId).toBe('!room:hs');
    expect(txn).toMatch(/^hypha\.mcp\.mention\./);
    expect(content).toMatchObject({
      msgtype: 'm.text',
      body: `${ANNA} ${BOB}`,
      'm.mentions': { user_ids: [ANNA, BOB] },
    });
    // the sender is the creator: their own session sends it
    expect(openPerson).toHaveBeenCalledWith({
      personId: 7,
      environment: 'production',
    });
  });

  it('the creator may name themselves: they stay in the list and in the message', async () => {
    const r = await run({ mention: ['me', 'anna'] });
    expect(r).toMatchObject({
      ok: true,
      data: { mention: { mentioned: ['Me Myself', 'Anna Lopez'] } },
    });
    expect(send.mock.calls[0]![2]).toMatchObject({
      body: `${ME} ${ANNA}`,
      'm.mentions': { user_ids: [ME, ANNA] },
    });
    // nobody adds the creator again: they are already in the room
    expect(joinPerson).not.toHaveBeenCalledWith(
      expect.objectContaining({ matrixUserId: ME }),
    );
  });

  it('a person without a chat account is named in notMentioned; the others are tagged', async () => {
    accounts[9] = null;
    try {
      const r = await run({ mention: ['anna', 'bob'] });
      expect(r).toMatchObject({
        ok: true,
        data: {
          mention: {
            mentioned: ['Anna Lopez'],
            notMentioned: [{ name: 'Bob Ray', reason: 'no_chat_account' }],
          },
        },
      });
      expect(send.mock.calls[0]![2]).toMatchObject({ body: ANNA });
    } finally {
      accounts[9] = BOB;
    }
  });

  it('a person who cannot be added is left out of the message and named', async () => {
    joinPerson.mockImplementation(
      async ({ matrixUserId }: { matrixUserId: string }) =>
        matrixUserId !== BOB,
    );
    const r = await run({ mention: ['anna', 'bob'] });
    expect(r).toMatchObject({
      ok: true,
      data: {
        mention: {
          mentioned: ['Anna Lopez'],
          notMentioned: [{ name: 'Bob Ray', reason: 'not_added' }],
        },
      },
    });
    expect(send.mock.calls[0]![2]).toMatchObject({
      body: ANNA,
      'm.mentions': { user_ids: [ANNA] },
    });
  });

  it('nobody addable means no message at all, and the create still succeeds', async () => {
    joinPerson.mockResolvedValue(false);
    const r = await run({ mention: ['anna'] });
    expect(r).toMatchObject({
      ok: true,
      data: {
        mention: {
          mentioned: [],
          notMentioned: [{ name: 'Anna Lopez', reason: 'not_added' }],
        },
      },
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('a room that is not ready tags nobody and says so, so the first comment can carry the same mention', async () => {
    ensure.mockResolvedValue({ kind: 'not_ready' });
    const r = await run({ mention: ['anna'] });
    expect(r).toMatchObject({
      ok: true,
      data: {
        discussion: 'not_ready',
        mention: {
          mentioned: [],
          notMentioned: [
            { name: 'Anna Lopez', reason: 'discussion_not_ready' },
          ],
        },
      },
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('a creator whose own chat is not connected posts nothing and every account holder is named', async () => {
    openPerson.mockResolvedValue({
      matrixUserIds: [],
      session: { kind: 'not_linked', why: 'no_account' },
    });
    const r = await run({ mention: ['anna', 'bob'] });
    expect(r).toMatchObject({
      ok: true,
      data: {
        mention: {
          mentioned: [],
          notMentioned: [
            { name: 'Anna Lopez', reason: 'not_connected' },
            { name: 'Bob Ray', reason: 'not_connected' },
          ],
        },
      },
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('a creator who was not added to the room is added before the message, or nothing is sent', async () => {
    ensure.mockResolvedValue({
      kind: 'ready',
      roomId: '!room:hs',
      bot: botSession,
      joinedAdmin: false,
    });
    joinPerson.mockImplementation(
      async ({ matrixUserId }: { matrixUserId: string }) => matrixUserId !== ME,
    );
    const r = await run({ mention: ['anna'] });
    expect(r).toMatchObject({
      ok: true,
      data: {
        mention: {
          notMentioned: [{ name: 'Anna Lopez', reason: 'not_connected' }],
        },
      },
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('a creator the tag step had to add counts as a participant', async () => {
    ensure.mockResolvedValue({
      kind: 'ready',
      roomId: '!room:hs',
      bot: botSession,
      joinedAdmin: false,
    });
    joinPerson.mockResolvedValue(true);
    const r = await run({ mention: ['anna'] });
    expect(r).toMatchObject({
      ok: true,
      data: { participant: true, mention: { mentioned: ['Anna Lopez'] } },
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a handle is matched as the member list shows it: a slug with an invisible character is found by its visible form', async () => {
    const zw = String.fromCharCode(0x200c);
    people.mockResolvedValue([
      row(7, 'me', 'Me Myself', '0x1'),
      row(8, 'a' + zw + 'b', 'Anna Lopez', '0x2'),
    ]);
    const r = await run({ mention: ['ab'] });
    expect(r).toMatchObject({
      ok: true,
      data: { mention: { mentioned: ['Anna Lopez'] } },
    });
  });

  it('two people whose handles look the same are never guessed between: the call is refused and nothing is written', async () => {
    const zw = String.fromCharCode(0x200c);
    people.mockResolvedValue([
      row(8, 'a' + zw + 'b', 'Anna Lopez', '0x2'),
      row(9, 'ab', 'Bob Ray', '0x3'),
    ]);
    const r = await run({ mention: ['ab'] });
    expect(r).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'mentionAmbiguous',
    });
    expect(store).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
  });

  it('handles the member list rewrites for display (a[b] shown as a(b)) never pick the wrong person: look-alikes are refused', async () => {
    people.mockResolvedValue([
      row(8, 'a[b]', 'Anna Lopez', '0x2'),
      row(9, 'a(b)', 'Bob Ray', '0x3'),
    ]);
    const r = await run({ mention: ['a(b)'] });
    expect(r).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'mentionAmbiguous',
    });
    expect(store).not.toHaveBeenCalled();
  });

  it('a Hangul filler in a slug (shown without it) cannot select a member whose slug is the visible form', async () => {
    for (const code of [0x3164, 0xffa0, 0x1160]) {
      const filler = String.fromCharCode(code);
      people.mockResolvedValue([
        row(8, 'a' + filler + 'b', 'Anna Lopez', '0x2'),
        row(9, 'ab', 'Bob Ray', '0x3'),
      ]);
      const r = await run({ mention: ['ab'] });
      expect(r).toMatchObject({
        ok: false,
        code: 'invalid_input',
        field: 'mentionAmbiguous',
      });
    }
    expect(store).not.toHaveBeenCalled();
  });

  it('symbol-only slugs the list rewrites for display ([*] shown as (*)) are refused as look-alikes', async () => {
    people.mockResolvedValue([
      row(8, '[*]', 'Anna Lopez', '0x2'),
      row(9, '(*)', 'Bob Ray', '0x3'),
    ]);
    const r = await run({ mention: ['(*)'] });
    expect(r).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'mentionAmbiguous',
    });
    expect(store).not.toHaveBeenCalled();
  });

  it('a rewritten handle with no look-alike still finds its person', async () => {
    people.mockResolvedValue([
      row(7, 'me', 'Me Myself', '0x1'),
      row(8, 'a[b]', 'Anna Lopez', '0x2'),
    ]);
    const r = await run({ mention: ['a(b)'] });
    expect(r).toMatchObject({
      ok: true,
      data: { mention: { mentioned: ['Anna Lopez'] } },
    });
  });

  it('the same person named twice, once with an invisible character, is tagged once', async () => {
    const zw = String.fromCharCode(0x200c);
    const r = await run({ mention: ['anna', 'anna' + zw] });
    expect(r).toMatchObject({
      ok: true,
      data: { mention: { mentioned: ['Anna Lopez'], notMentioned: [] } },
    });
    expect(joinPerson).toHaveBeenCalledTimes(1);
  });

  it('a message the homeserver refuses is reported, never fatal', async () => {
    send.mockRejectedValue(new Error('boom'));
    const r = await run({ mention: ['anna'] });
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

  it('past the deadline, people not tagged yet are `pending` (they may still be tagged), not `not_added`', async () => {
    vi.useFakeTimers();
    try {
      send.mockImplementation(() => new Promise(() => undefined));
      const keepAlive = vi.fn();
      const pending = run(
        { mention: ['anna'] },
        { ...deps(), discussion: { environment: 'production', keepAlive } },
      );
      await vi.advanceTimersByTimeAsync(8_100);
      const r = await pending;
      expect(r).toMatchObject({
        ok: true,
        data: {
          mention: {
            mentioned: [],
            notMentioned: [{ name: 'Anna Lopez', reason: 'pending' }],
          },
        },
      });
      // the work keeps running after the answer
      expect(keepAlive).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a space with no on-chain id refuses with its own field, not "not a member"', async () => {
    findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: null });
    const r = await run({ mention: ['anna'] });
    expect(r).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'mentionRoster',
    });
    expect(store).not.toHaveBeenCalled();
  });

  it('a duplicate tags nobody again', async () => {
    store.mockResolvedValue({
      duplicate: true,
      signal: {
        id: 99,
        slug: 'coh-abcd1234',
        type: 'Need',
        title: 'Water',
        description: 'The well is dry.',
        tags: [],
        createdAt: new Date('2026-12-03T10:00:00Z'),
        origin: { kind: 'mcp_client', clientLabel: 'Example AI' },
        board: 'general',
      },
    });
    findRoom.mockResolvedValue({ roomId: '!room:hs' });
    const r = await run({ mention: ['anna'] });
    expect(r).toMatchObject({
      ok: true,
      data: {
        duplicate: true,
        mention: {
          mentioned: [],
          notMentioned: [{ name: 'Anna Lopez', reason: 'already_created' }],
        },
      },
    });
    expect(send).not.toHaveBeenCalled();
    expect(joinPerson).not.toHaveBeenCalled();
  });

  it('a handle that is no member or delegate refuses the whole call before anything is written or spent', async () => {
    const r = await run({ mention: ['anna', 'nobody'] });
    expect(r).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'mention',
    });
    expect(store).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
    expect(ensure).not.toHaveBeenCalled();
  });

  it('a roster that cannot be read refuses the call and writes nothing', async () => {
    roster.mockRejectedValue(new Error('rpc down'));
    const r = await run({ mention: ['anna'] });
    expect(r).toMatchObject({ ok: false, code: 'chain_read_failed' });
    expect(store).not.toHaveBeenCalled();
  });

  it('at most 10 people per call, each named once, matched without case', async () => {
    const eleven = Array.from({ length: 11 }, (_, i) => `p${i}`);
    expect(await run({ mention: eleven })).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'mention',
    });
    const r = await run({ mention: ['ANNA', 'anna', 'Anna'] });
    expect(r).toMatchObject({
      ok: true,
      data: { mention: { mentioned: ['Anna Lopez'] } },
    });
    expect(send.mock.calls[0]![2]).toMatchObject({ body: ANNA });
  });

  it('without mention nothing is read or posted, and the answer carries no mention field', async () => {
    const r = await run({});
    expect(r).toMatchObject({ ok: true });
    expect((r as { data: object }).data).not.toHaveProperty('mention');
    expect(roster).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('no id of any kind is in the answer', async () => {
    const r = await run({ mention: ['me', 'anna', 'bob'] });
    const text = JSON.stringify((r as { data: object }).data);
    expect(text).not.toMatch(/dev_privy|@[a-z_]+:hs|0x[0-9a-f]/i);
  });
});
