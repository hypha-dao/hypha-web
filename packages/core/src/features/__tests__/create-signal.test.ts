import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
/** Any channel: the data modules are faked, so the id only has to be present. */
const TEST_CHANNEL_ID = 'test-channel';

const findSpace = vi.fn();
// The data-access boundary is faked: no database, no query module.
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_request: unknown, ...a: unknown[]) =>
    findSpace(...a),
}));
const decide = vi.fn();
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: (...a: unknown[]) => decide(...a),
}));
const store = vi.fn();
const workflow = vi.fn();
const findSignals = vi.fn();
const cast = vi.fn();
const totals = vi.fn();
vi.mock('../../data-access/signals', () => ({
  UnknownBoardError: class UnknownBoardError extends Error {},
  createSignalUnlessDuplicate: (...a: unknown[]) => store(...a),
  readSignalWorkflowConfig: (_r: unknown, ...a: unknown[]) => workflow(...a),
  findSignalsInSpace: (_r: unknown, ...a: unknown[]) => findSignals(...a),
  castSignalVote: (_r: unknown, ...a: unknown[]) => cast(...a),
  removeSignalVote: vi.fn(),
  selectSignalUpvotes: (_r: unknown, ...a: unknown[]) => totals(...a),
}));
vi.mock('../../coherence/server/web3/get-member-voting-power', () => ({
  getMemberVotingPower: vi.fn(),
}));
const findRoom = vi.fn();
const creatorAccount = vi.fn();
vi.mock('../../data-access/signal-discussions', () => ({
  findSignalRoom: (_r: unknown, ...a: unknown[]) => findRoom(...a),
  findPersonMatrixAccount: (_r: unknown, ...a: unknown[]) =>
    creatorAccount(...a),
}));
const ensure = vi.fn();
vi.mock('../signal-discussion/ensure-room', () => ({
  ensureSignalRoom: (_r: unknown, ...a: unknown[]) => ensure(...a),
}));

import { createSignal } from '../create-signal';
import { appOrigin, mcpClientOrigin, type Origin } from '../../origin';

type TestCaller = {
  via?: { clientId: string | null; clientName?: string | null };
};
/** The context the MCP edge builds: the caller and an AI client origin from its token. */
const ctx = (c: never, origin?: Origin) => {
  const via = (c as TestCaller).via;
  return {
    actor: c,
    channelId: TEST_CHANNEL_ID,
    origin:
      origin ??
      (via?.clientId
        ? mcpClientOrigin({
            clientId: via.clientId,
            clientName: via.clientName ?? null,
          })
        : appOrigin()),
  };
};
const run = (i: unknown, c: never, d: ReturnType<typeof deps>) =>
  createSignal(i as never, ctx(c), d);
const caller = (over: Record<string, unknown> = {}) =>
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
    ...over,
  } as never);
const input = {
  spaceSlug: 'alpha',
  type: 'Need' as const,
  title: '  Water  ',
  description: ' The well is dry. ',
  tags: ['water', 'Water', ' AI Signal ', 'urgent'],
};
const take = vi.fn();
const deps = () => ({ rateLimiter: { take } });

beforeEach(() => {
  vi.clearAllMocks();
  findRoom.mockResolvedValue(null);
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ ok: true });
  take.mockReturnValue({ ok: true });
  store.mockImplementation(async (_ctx, signal) => ({
    duplicate: false,
    signal: {
      id: 99,
      slug: 'coh-abcd1234',
      type: signal.type,
      title: signal.title,
      description: signal.description,
      tags: signal.tags,
      createdAt: new Date('2026-11-27T10:00:00Z'),
      origin: { kind: 'mcp_client', clientLabel: 'Example AI' },
      board: signal.board ?? 'general',
    },
  }));
  workflow.mockResolvedValue({
    boards: [
      { slug: 'general', name: 'General', position: 0, archived: false },
      { slug: 'ops', name: 'Ops', position: 1, archived: false },
      { slug: 'old', name: 'Old', position: 2, archived: true },
    ],
    statuses: [],
  });
  findSignals.mockResolvedValue([
    {
      id: 99,
      slug: 'coh-abcd1234',
      creatorId: 7,
      archived: false,
      type: 'Need',
      title: 'Water',
      description: 'd',
      tags: [],
      board: 'general',
    },
  ]);
  cast.mockResolvedValue({ outcome: 'written', previous: null });
  totals.mockResolvedValue(new Map());
});

describe('createSignal', () => {
  it('creates with the trimmed text, cleaned tags and the origin from the token', async () => {
    const r = await run(input, caller(), deps());
    expect(r).toEqual({
      ok: true,
      data: {
        id: 99,
        spaceId: 5,
        slug: 'coh-abcd1234',
        spaceSlug: 'alpha',
        type: 'Need',
        title: 'Water',
        description: 'The well is dry.',
        tags: ['water', 'urgent'],
        createdAt: '2026-11-27T10:00:00.000Z',
        duplicate: false,
        origin: { kind: 'mcp_client', clientLabel: 'Example AI' },
        board: 'general',
        // No room deps given: no discussion is started.
        discussion: 'not_ready',
        participant: false,
        discussionStarted: false,
      },
    });
    expect(ensure).not.toHaveBeenCalled();
    const [written, signal, rule] = store.mock.calls[0]!;
    expect(signal).toEqual({
      spaceId: 5,
      creatorId: 7,
      type: 'Need',
      title: 'Water',
      description: 'The well is dry.',
      tags: ['water', 'urgent'],
    });
    expect(rule.windowSeconds).toBe(600);
    expect(rule.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(
      rule.sameContent({ title: 'WATER', description: 'the well  is dry.' }),
    ).toBe(true);
    expect(rule.sameContent({ title: 'Water', description: 'Other' })).toBe(
      false,
    );
    expect(written.origin).toMatchObject({
      kind: 'mcp_client',
      clientId: 'https://client.example/meta.json',
      clientLabel: 'Example AI',
    });
    expect(take).toHaveBeenCalledWith('signals.create:test-channel:7');
  });

  it('asks the write rule with the signals:write scope', async () => {
    await run(input, caller(), deps());
    expect(decide).toHaveBeenCalledWith(
      { id: 5, slug: 'alpha', web3SpaceId: 50 },
      expect.objectContaining({ actor: expect.anything() }),
      { scope: 'signals:write' },
      { readMembership: undefined },
    );
  });

  it('a refusal of the write rule is returned as is, and spends no rate budget', async () => {
    decide.mockResolvedValue({ ok: false, code: 'forbidden', message: 'x' });
    expect(await run(input, caller(), deps())).toMatchObject({
      code: 'forbidden',
    });
    expect(take).not.toHaveBeenCalled();
    expect(store).not.toHaveBeenCalled();
  });

  it('an unknown space is not found', async () => {
    findSpace.mockResolvedValue(null);
    expect(await run(input, caller(), deps())).toMatchObject({
      code: 'not_found',
    });
    expect(decide).not.toHaveBeenCalled();
  });

  it('rate limited: nothing written, and the retry time is passed on', async () => {
    take.mockReturnValue({ ok: false, retryAfterSeconds: 42 });
    expect(await run(input, caller(), deps())).toMatchObject({
      code: 'rate_limited',
      retryAfterSeconds: 42,
    });
    expect(store).not.toHaveBeenCalled();
  });

  it('a duplicate is returned with duplicate: true', async () => {
    store.mockImplementation(async (_ctx, signal) => ({
      duplicate: true,
      signal: {
        id: 50,
        slug: 'coh-old',
        type: signal.type,
        title: signal.title,
        description: signal.description,
        tags: [],
        createdAt: new Date('2026-11-27T09:55:00Z'),
        origin: { kind: 'mcp_client', clientLabel: null },
      },
    }));
    const r = await run(input, caller(), deps());
    expect(r).toMatchObject({ ok: true, data: { id: 50, duplicate: true } });
  });

  it.each([
    ['an empty title', { title: '   ' }, 'title'],
    ['a long title', { title: 'x'.repeat(51) }, 'title'],
    ['a long description', { description: 'x'.repeat(4001) }, 'description'],
    ['an unknown type', { type: 'Trend' }, 'type'],
    // Valid on older signals, no longer offered for new ones (#2811).
    ['a type no longer offered', { type: 'Action' }, 'type'],
    ['a type no longer offered', { type: 'Bug' }, 'type'],
    [
      'too many tags',
      { tags: Array.from({ length: 11 }, (_, i) => `t${i}`) },
      'tags',
    ],
    ['a long tag', { tags: ['x'.repeat(41)] }, 'tags'],
  ])('refuses %s without echoing it', async (_label, over, field) => {
    const r = await run({ ...input, ...(over as object) }, caller(), deps());
    expect(r).toMatchObject({ ok: false, code: 'invalid_input' });
    expect((r as { message: string }).message.toLowerCase()).toContain(field);
    expect(findSpace).not.toHaveBeenCalled();
  });

  it('refuses a caller without via, or a token without a client id', async () => {
    expect(
      await run(
        input,
        { kind: 'user', person: { id: 7 }, address: '0x1' } as never,
        deps(),
      ),
    ).toMatchObject({ code: 'unauthenticated' });
    const noClient = caller({
      via: { clientId: null, scopes: ['signals:write'], spaceGrants: null },
    });
    expect(await run(input, noClient, deps())).toMatchObject({
      code: 'forbidden',
    });
    expect(store).not.toHaveBeenCalled();
  });

  it('records no client name when the token carries none', async () => {
    const noName = caller({
      via: {
        clientId: 'hypha-cursor',
        scopes: ['signals:write'],
        spaceGrants: null,
      },
    });
    await run(input, noName, deps());
    expect(store.mock.calls[0]![0].origin).toMatchObject({
      kind: 'mcp_client',
      clientId: 'hypha-cursor',
      clientLabel: null,
    });
  });
  it('refuses an origin that does not match the caller, and writes nothing', async () => {
    const otherClient = mcpClientOrigin({ clientId: 'another-client' });
    expect(
      await createSignal(input, ctx(caller(), otherClient), deps()),
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(
      await createSignal(input, ctx(caller(), appOrigin()), deps()),
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(findSpace).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
    expect(store).not.toHaveBeenCalled();
  });

  it('waits for an asynchronous rate limiter', async () => {
    take.mockResolvedValue({ ok: false, retryAfterSeconds: 60 });
    expect(await run(input, caller(), deps())).toMatchObject({
      code: 'rate_limited',
      retryAfterSeconds: 60,
    });
    expect(store).not.toHaveBeenCalled();
  });

  describe('board and initial vote (#2775)', () => {
    const readVotingPower = vi.fn();
    const mirror = vi.fn();
    const withVote = () => ({
      ...deps(),
      vote: { rateLimiter: { take }, mirror, readVotingPower },
    });
    beforeEach(() => {
      readVotingPower.mockResolvedValue({
        votingPower: 100n,
        votingPowerSource: 1,
        tokenDecimals: 18,
      });
    });

    it('puts the signal on a chosen board of the space', async () => {
      const r = await run({ ...input, board: 'ops' }, caller(), deps());
      expect(store.mock.calls[0]![1]).toMatchObject({ board: 'ops' });
      expect(r.ok && r.data.board).toBe('ops');
    });

    it('without a board the store picks the default board, as today', async () => {
      await run(input, caller(), deps());
      expect(store.mock.calls[0]![1]).not.toHaveProperty('board');
      expect(workflow).not.toHaveBeenCalled();
    });

    it.each(['nope', 'old'])(
      'refuses the unknown or archived board %s before writing or spending budget',
      async (board) => {
        expect(await run({ ...input, board }, caller(), deps())).toMatchObject({
          ok: false,
          code: 'invalid_input',
          field: 'board',
        });
        expect(store).not.toHaveBeenCalled();
        expect(take).not.toHaveBeenCalled();
      },
    );

    it('casts no vote unless asked', async () => {
      const r = await run(input, caller(), withVote());
      expect(r.ok).toBe(true);
      expect(cast).not.toHaveBeenCalled();
      if (!r.ok) return;
      expect(r.data).not.toHaveProperty('initialVote');
    });

    it('casts the initial upvote with the share, through the vote path', async () => {
      const r = await run(
        { ...input, initialVote: { share: 40 } },
        caller(),
        withVote(),
      );
      expect(cast).toHaveBeenCalledWith(
        expect.objectContaining({
          signalId: 99,
          personId: 7,
          direction: 'up',
          votingPower: '40',
        }),
      );
      expect(take).toHaveBeenCalledWith('signals.vote:test-channel:7');
      expect(mirror).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'upvote', amount: 40n }),
      );
      expect(r.ok && r.data.initialVote).toMatchObject({
        outcome: 'ok',
        share: 40,
      });
    });

    it('a failed vote leaves the signal created and says why', async () => {
      readVotingPower.mockResolvedValue({
        votingPower: 0n,
        votingPowerSource: 1,
        tokenDecimals: 18,
      });
      const r = await run(
        { ...input, initialVote: { share: 100 } },
        caller(),
        withVote(),
      );
      expect(r.ok).toBe(true);
      expect(r.ok && r.data.initialVote).toMatchObject({
        outcome: 'no_voting_power',
      });
      expect(cast).not.toHaveBeenCalled();
    });

    it('a voting power that cannot be read is reported as such, and the signal stays', async () => {
      readVotingPower.mockRejectedValue(new Error('rpc'));
      const r = await run(
        { ...input, initialVote: { share: 100 } },
        caller(),
        withVote(),
      );
      expect(r.ok).toBe(true);
      expect(r.ok && r.data.initialVote).toMatchObject({
        outcome: 'voting_power_unavailable',
        share: null,
      });
      expect(cast).not.toHaveBeenCalled();
    });

    it('a duplicate create does not vote again', async () => {
      store.mockImplementation(async (_ctx, signal) => ({
        duplicate: true,
        signal: {
          id: 99,
          slug: 'coh-abcd1234',
          type: signal.type,
          title: signal.title,
          description: signal.description,
          tags: signal.tags,
          createdAt: new Date('2026-11-27T10:00:00Z'),
          origin: { kind: 'mcp_client', clientLabel: 'Example AI' },
          board: 'general',
        },
      }));
      const r = await run(
        { ...input, initialVote: { share: 100 } },
        caller(),
        withVote(),
      );
      expect(r.ok && r.data.initialVote).toEqual({
        outcome: 'skipped_duplicate',
      });
      expect(cast).not.toHaveBeenCalled();
      expect(readVotingPower).not.toHaveBeenCalled();
    });

    it('refuses a share outside 1 to 100', async () => {
      for (const share of [0, 101, 2.5]) {
        expect(
          await run({ ...input, initialVote: { share } }, caller(), withVote()),
        ).toMatchObject({ ok: false, code: 'invalid_input' });
      }
      expect(store).not.toHaveBeenCalled();
    });
  });
});

describe('createSignal: the discussion (#2610 batch 4a)', () => {
  const ME = '@prod_privy_did_privy_me:matrix.example';
  const withRoom = () => ({
    rateLimiter: { take },
    discussion: { environment: 'production' },
  });
  const me = (over: Record<string, unknown> = {}) =>
    caller({ person: { id: 7 }, ...over });
  beforeEach(() => {
    creatorAccount.mockResolvedValue(ME);
    ensure.mockResolvedValue({
      kind: 'ready',
      roomId: '!r:x',
      bot: {},
    });
  });

  it('starts the discussion with the creator as admin and member', async () => {
    const r = await run(input, me(), withRoom());
    // The stored link decides, not whether a session works right now.
    expect(creatorAccount).toHaveBeenCalledWith({
      personId: 7,
      environment: 'production',
    });
    expect(ensure).toHaveBeenCalledWith({
      signal: { id: 99, title: 'Water' },
      spaceId: 5,
      admin: expect.any(Promise),
      joinAdmin: true,
    });
    expect(await ensure.mock.calls[0]![0].admin).toBe(ME);
    expect(r).toMatchObject({
      ok: true,
      data: { discussion: 'ready', discussionStarted: true },
    });
    expect(JSON.stringify(r)).not.toMatch(/matrix\.example|!r:x/);
  });

  it('says whether the creator was added to the discussion', async () => {
    // The room step reports the join: a creator without a connected chat is not in it.
    ensure.mockResolvedValue({
      kind: 'ready',
      roomId: '!r:x',
      bot: {},
      joinedAdmin: true,
    });
    expect(await run(input, me(), withRoom())).toMatchObject({
      data: { discussion: 'ready', participant: true },
    });
    ensure.mockResolvedValue({
      kind: 'ready',
      roomId: '!r:x',
      bot: {},
      joinedAdmin: false,
    });
    expect(await run(input, me(), withRoom())).toMatchObject({
      data: { discussion: 'ready', participant: false },
    });
  });

  it('a join that ends after the room step returned still counts, when the response is built', async () => {
    // The room step returns at its deadline with the join running; the vote keeps the call open.
    const room = { kind: 'ready', roomId: '!r:x', bot: {}, joinedAdmin: false };
    ensure.mockResolvedValue(room);
    setTimeout(() => {
      room.joinedAdmin = true;
    }, 1);
    cast.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ outcome: 'written', previous: null }), 20),
        ),
    );
    const r = await run({ ...input, initialVote: { share: 100 } }, me(), {
      ...withRoom(),
      vote: {
        rateLimiter: { take },
        mirror: vi.fn(),
        readVotingPower: vi.fn().mockResolvedValue({
          votingPower: 100n,
          votingPowerSource: 1,
          tokenDecimals: 18,
        }),
      },
    });
    expect(r).toMatchObject({ ok: true, data: { participant: true } });
  });

  it('a creator without a connected chat: the room is still started, without them', async () => {
    creatorAccount.mockResolvedValue(null);
    await run(input, me(), withRoom());
    expect(await ensure.mock.calls[0]![0].admin).toBeNull();
  });

  it('a slow or failing chat lookup never fails the create', async () => {
    creatorAccount.mockReturnValue(new Promise(() => undefined));
    expect(await run(input, me(), withRoom())).toMatchObject({
      ok: true,
      data: { discussion: 'ready' },
    });
    // The real room step handles the rejection (see ensure-room.test.ts).
    ensure.mockImplementation(async ({ admin }) => {
      await Promise.resolve(admin).catch(() => null);
      return { kind: 'not_ready' };
    });
    creatorAccount.mockRejectedValue(new Error('matrix down'));
    expect(await run(input, me(), withRoom())).toMatchObject({
      ok: true,
      data: { discussion: 'not_ready' },
    });
  });

  it('a room someone else linked meanwhile is ready, but not started by this call', async () => {
    ensure.mockResolvedValue({ kind: 'ready', roomId: '!r:x', bot: null });
    expect(await run(input, me(), withRoom())).toMatchObject({
      data: { discussion: 'ready', discussionStarted: false },
    });
  });

  it('a discussion that cannot be started never fails the create', async () => {
    ensure.mockResolvedValue({ kind: 'not_ready' });
    expect(await run(input, me(), withRoom())).toMatchObject({
      ok: true,
      data: { id: 99, discussion: 'not_ready' },
    });
    ensure.mockRejectedValue(new Error('unexpected'));
    expect(await run(input, me(), withRoom())).toMatchObject({
      ok: true,
      data: { id: 99, discussion: 'not_ready' },
    });
  });

  it('a duplicate starts nothing and reports the earlier signal’s discussion', async () => {
    store.mockImplementation(async (_ctx, signal) => ({
      duplicate: true,
      signal: {
        id: 50,
        slug: 'coh-old',
        type: signal.type,
        title: signal.title,
        description: signal.description,
        tags: [],
        createdAt: new Date('2026-11-27T09:55:00Z'),
        origin: { kind: 'mcp_client', clientLabel: null },
        board: 'general',
      },
    }));
    findRoom.mockResolvedValue({ id: 50, slug: 'coh-old', roomId: '!old:x' });
    expect(await run(input, me(), withRoom())).toMatchObject({
      data: { duplicate: true, discussion: 'ready' },
    });
    expect(findRoom).toHaveBeenCalledWith({ spaceId: 5, slug: 'coh-old' });
    findRoom.mockResolvedValue({ id: 50, slug: 'coh-old', roomId: null });
    expect(await run(input, me(), withRoom())).toMatchObject({
      data: { duplicate: true, discussion: 'not_ready' },
    });
    expect(ensure).not.toHaveBeenCalled();
    expect(creatorAccount).not.toHaveBeenCalled();
  });

  it('a refused create starts nothing', async () => {
    decide.mockResolvedValueOnce({ ok: false, code: 'forbidden' });
    await run(input, me(), withRoom());
    take.mockReturnValueOnce({ ok: false, retryAfterSeconds: 3 });
    await run(input, me(), withRoom());
    expect(ensure).not.toHaveBeenCalled();
    expect(creatorAccount).not.toHaveBeenCalled();
  });
});
