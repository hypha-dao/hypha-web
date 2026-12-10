import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
/** Any channel: the data modules are faked, so the id only has to be present. */
const TEST_CHANNEL_ID = 'test-channel';

const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_request: unknown, ...a: unknown[]) =>
    findSpace(...a),
}));
const decide = vi.fn();
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: (...a: unknown[]) => decide(...a),
}));
// The chain read is injected in every test; the real module is never reached.
vi.mock('../../coherence/server/web3/get-member-voting-power', () => ({
  getMemberVotingPower: () => {
    throw new Error('not in tests');
  },
}));
const findSignals = vi.fn();
const cast = vi.fn();
const remove = vi.fn();
const totals = vi.fn();
vi.mock('../../data-access/signals', () => ({
  findSignalsInSpace: (_r: unknown, ...a: unknown[]) => findSignals(...a),
  castSignalVote: (_r: unknown, ...a: unknown[]) => cast(...a),
  removeSignalVote: (_r: unknown, ...a: unknown[]) => remove(...a),
  selectSignalUpvotes: (_r: unknown, ...a: unknown[]) => totals(...a),
}));

import { voteSignals } from '../vote-signals';
import { appOrigin, mcpClientOrigin } from '../../origin';

const ADDRESS = '0x00000000000000000000000000000000000000aa';
const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    person: { id: 7 },
    address: ADDRESS,
    via: {
      clientId: 'https://client.example/meta.json',
      scopes: ['spaces:read', 'signals:write'],
      spaceGrants: null,
      clientName: 'Example AI',
    },
    ...over,
  } as never);
const ctx = (c = caller()) => ({
  actor: c,
  channelId: TEST_CHANNEL_ID,
  origin: mcpClientOrigin({
    clientId: 'https://client.example/meta.json',
    clientName: 'Example AI',
  }),
});

const take = vi.fn();
const mirror = vi.fn();
const readVotingPower = vi.fn();
const deps = () => ({
  rateLimiter: { take },
  mirror,
  readVotingPower,
});

const row = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  slug: `coh-${id}`,
  creatorId: 3,
  archived: false,
  type: 'Need',
  title: 't',
  description: 'd',
  tags: [],
  board: 'general',
  ...over,
});

const run = (votes: unknown[], c = caller()) =>
  voteSignals({ spaceSlug: 'alpha', votes } as never, ctx(c), deps());

beforeEach(() => {
  vi.clearAllMocks();
  mirror.mockReset();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ ok: true });
  take.mockResolvedValue({ ok: true });
  readVotingPower.mockResolvedValue({
    votingPower: 1000n,
    votingPowerSource: 1,
    tokenDecimals: 18,
  });
  findSignals.mockResolvedValue([row(1), row(2), row(3)]);
  cast.mockResolvedValue({ outcome: 'written', previous: null });
  remove.mockResolvedValue({ outcome: 'written', previous: 'up' });
  totals.mockResolvedValue(
    new Map([
      [
        1,
        {
          coherenceId: 1,
          upCount: 3,
          downCount: 1,
          totalVotingPower: '900',
          tokenDecimals: 18,
          myDirection: 'up',
          myVotingPower: '500',
        },
      ],
    ]),
  );
});

describe('voteSignals', () => {
  it('casts a token vote with the share of the voting power read once, and mirrors the upvote', async () => {
    const r = await run([{ signalSlug: 'coh-1', vote: 'up', share: 50 }]);
    expect(r.ok).toBe(true);
    expect(readVotingPower).toHaveBeenCalledTimes(1);
    expect(readVotingPower).toHaveBeenCalledWith({
      memberAddress: ADDRESS,
      web3SpaceId: 50,
    });
    expect(cast).toHaveBeenCalledWith({
      signalId: 1,
      personId: 7,
      direction: 'up',
      votingPower: '500',
      maxVotingPower: '1000',
      tokenDecimals: 18,
    });
    expect(mirror).toHaveBeenCalledWith({
      web3SpaceId: 50,
      signalId: 1,
      voter: ADDRESS,
      amount: 500n,
      kind: 'upvote',
    });
    expect(take).toHaveBeenCalledWith('signals.vote:test-channel:7');
    if (!r.ok) return;
    expect(r.data).toEqual({
      spaceId: 5,
      spaceSlug: 'alpha',
      votingMode: 'token',
      items: [
        {
          signalSlug: 'coh-1',
          signalId: 1,
          outcome: 'ok',
          changed: true,
          vote: 'up',
          share: 50,
          upvotes: {
            upCount: 3,
            downCount: 1,
            netVoterCount: 2,
            totalVotingPower: '900',
            votingPowerDecimals: 18,
          },
        },
      ],
      counts: { ok: 1, unchanged: 0, failed: 0 },
    });
  });

  it('a one-member-one-vote space ignores the share and stores the whole vote', async () => {
    readVotingPower.mockResolvedValue({
      votingPower: 1n,
      votingPowerSource: 2,
      tokenDecimals: 0,
    });
    const r = await run([{ signalSlug: 'coh-1', vote: 'up', share: 10 }]);
    expect(cast).toHaveBeenCalledWith(
      expect.objectContaining({ votingPower: '1', maxVotingPower: '1' }),
    );
    expect(r.ok && r.data.votingMode).toBe('one-member-one-vote');
    expect(r.ok && r.data.items[0]!.share).toBe(100);
  });

  it('a tiny share still counts at least one unit', async () => {
    readVotingPower.mockResolvedValue({
      votingPower: 3n,
      votingPowerSource: 1,
      tokenDecimals: 18,
    });
    await run([{ signalSlug: 'coh-1', vote: 'up', share: 1 }]);
    expect(cast).toHaveBeenCalledWith(
      expect.objectContaining({ votingPower: '1' }),
    );
  });

  it('a downvote replacing an upvote mirrors the removal; a fresh downvote mirrors nothing', async () => {
    cast.mockResolvedValueOnce({ outcome: 'written', previous: 'up' });
    cast.mockResolvedValueOnce({ outcome: 'written', previous: null });
    await run([
      { signalSlug: 'coh-1', vote: 'down' },
      { signalSlug: 'coh-2', vote: 'down' },
    ]);
    expect(mirror).toHaveBeenCalledTimes(1);
    expect(mirror).toHaveBeenCalledWith({
      web3SpaceId: 50,
      signalId: 1,
      voter: ADDRESS,
      kind: 'removal',
    });
  });

  it('an unchanged vote writes nothing new, mirrors nothing and is counted as unchanged', async () => {
    cast.mockResolvedValue({ outcome: 'unchanged', previous: 'up' });
    const r = await run([{ signalSlug: 'coh-1', vote: 'up' }]);
    expect(mirror).not.toHaveBeenCalled();
    expect(r.ok && r.data.items[0]).toMatchObject({
      outcome: 'ok',
      changed: false,
    });
    expect(r.ok && r.data.counts).toEqual({ ok: 0, unchanged: 1, failed: 0 });
  });

  it('removing an upvote mirrors the removal; removing nothing changes nothing', async () => {
    remove.mockResolvedValueOnce({ outcome: 'written', previous: 'up' });
    remove.mockResolvedValueOnce({ outcome: 'unchanged', previous: null });
    const r = await run([
      { signalSlug: 'coh-1', vote: 'remove' },
      { signalSlug: 'coh-2', vote: 'remove' },
    ]);
    expect(remove).toHaveBeenCalledWith({ signalId: 1, personId: 7 });
    expect(mirror).toHaveBeenCalledTimes(1);
    expect(mirror).toHaveBeenCalledWith(
      expect.objectContaining({ signalId: 1, kind: 'removal' }),
    );
    expect(r.ok && r.data.items.map((i) => [i.changed, i.share])).toEqual([
      [true, null],
      [false, null],
    ]);
  });

  it('a list with mixed results reports each item and does not stop at a failure', async () => {
    findSignals.mockResolvedValue([
      row(1),
      row(2, { archived: true }),
      row(4),
      row(5),
    ]);
    cast.mockImplementation(async ({ signalId }: { signalId: number }) => {
      if (signalId === 4) throw new Error('db down');
      return { outcome: 'written', previous: null };
    });
    const r = await run([
      { signalSlug: 'coh-1', vote: 'up' },
      { signalSlug: 'coh-2', vote: 'up' },
      { signalSlug: 'coh-9', vote: 'up' },
      { signalSlug: 'coh-4', vote: 'up' },
      { signalSlug: 'coh-5', vote: 'down' },
    ]);
    expect(r.ok && r.data.items.map((i) => i.outcome)).toEqual([
      'ok',
      'archived',
      'not_found',
      'failed',
      'ok',
    ]);
    expect(r.ok && r.data.counts).toEqual({ ok: 2, unchanged: 0, failed: 3 });
    // Archived and unknown signals spend no budget and write nothing.
    expect(take).toHaveBeenCalledTimes(3);
    expect(cast).toHaveBeenCalledTimes(3);
    // The vote after the failure went through.
    expect(cast).toHaveBeenLastCalledWith(
      expect.objectContaining({ signalId: 5, direction: 'down' }),
    );
  });

  it('looks signals up in the checked space only, so a signal of another space is not found', async () => {
    findSignals.mockResolvedValue([]);
    const r = await run([{ signalSlug: 'coh-other-space', vote: 'up' }]);
    expect(findSignals).toHaveBeenCalledWith({
      spaceId: 5,
      slugs: ['coh-other-space'],
    });
    expect(r.ok && r.data.items[0]!.outcome).toBe('not_found');
    expect(cast).not.toHaveBeenCalled();
  });

  it('a signal archived between the check and the write is reported as archived', async () => {
    cast.mockResolvedValue({ outcome: 'archived' });
    const r = await run([{ signalSlug: 'coh-1', vote: 'up' }]);
    expect(r.ok && r.data.items[0]!.outcome).toBe('archived');
    expect(mirror).not.toHaveBeenCalled();
  });

  it('no voting power refuses up and down votes, but a removal still works', async () => {
    readVotingPower.mockResolvedValue({
      votingPower: 0n,
      votingPowerSource: 1,
      tokenDecimals: 18,
    });
    const r = await run([
      { signalSlug: 'coh-1', vote: 'up' },
      { signalSlug: 'coh-2', vote: 'remove' },
    ]);
    expect(r.ok && r.data.items.map((i) => i.outcome)).toEqual([
      'no_voting_power',
      'ok',
    ]);
    expect(cast).not.toHaveBeenCalled();
  });

  it('once the rate budget is spent, the rest of the list is rate limited and not tried', async () => {
    take
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, retryAfterSeconds: 30 });
    const r = await run([
      { signalSlug: 'coh-1', vote: 'up' },
      { signalSlug: 'coh-2', vote: 'up' },
      { signalSlug: 'coh-3', vote: 'up' },
    ]);
    expect(r.ok && r.data.items.map((i) => i.outcome)).toEqual([
      'ok',
      'rate_limited',
      'rate_limited',
    ]);
    expect(take).toHaveBeenCalledTimes(2);
    expect(cast).toHaveBeenCalledTimes(1);
  });

  it('a limiter that throws fails only that item; the next item asks again', async () => {
    take
      .mockResolvedValueOnce({ ok: true })
      .mockRejectedValueOnce(new Error('firewall down'))
      .mockResolvedValueOnce({ ok: true });
    const r = await run([
      { signalSlug: 'coh-1', vote: 'up' },
      { signalSlug: 'coh-2', vote: 'up' },
      { signalSlug: 'coh-3', vote: 'up' },
    ]);
    expect(r.ok && r.data.items.map((i) => i.outcome)).toEqual([
      'ok',
      'failed',
      'ok',
    ]);
    expect(cast).toHaveBeenCalledTimes(2);
  });

  it('a mirror that throws does not turn a stored vote into a failure', async () => {
    mirror.mockImplementation(() => {
      throw new Error('no request scope');
    });
    remove.mockResolvedValue({ outcome: 'written', previous: 'up' });
    const r = await run([
      { signalSlug: 'coh-1', vote: 'up' },
      { signalSlug: 'coh-2', vote: 'remove' },
    ]);
    expect(r.ok && r.data.items.map((i) => [i.outcome, i.changed])).toEqual([
      ['ok', true],
      ['ok', true],
    ]);
  });

  it('a failed totals read keeps every outcome, with null totals and the vote as written', async () => {
    totals.mockRejectedValue(new Error('db down'));
    const r = await run([
      { signalSlug: 'coh-1', vote: 'down' },
      { signalSlug: 'coh-2', vote: 'remove' },
    ]);
    expect(r.ok && r.data.items).toEqual([
      expect.objectContaining({
        outcome: 'ok',
        changed: true,
        vote: 'down',
        upvotes: null,
      }),
      expect.objectContaining({ outcome: 'ok', vote: null, upvotes: null }),
    ]);
  });

  it('with no totals, a signal this call did not vote on has an unknown vote', async () => {
    totals.mockRejectedValue(new Error('db down'));
    take
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, retryAfterSeconds: 30 });
    const r = await run([
      { signalSlug: 'coh-1', vote: 'up' },
      { signalSlug: 'coh-2', vote: 'up' },
    ]);
    expect(r.ok && r.data.items.map((i) => [i.outcome, i.vote])).toEqual([
      ['ok', 'up'],
      ['rate_limited', 'unknown'],
    ]);
  });

  it('with totals, a signal this call did not vote on shows the stored vote', async () => {
    take.mockResolvedValueOnce({ ok: false, retryAfterSeconds: 30 });
    const r = await run([{ signalSlug: 'coh-1', vote: 'down' }]);
    expect(r.ok && r.data.items[0]).toMatchObject({
      outcome: 'rate_limited',
      vote: 'up',
    });
  });

  it('a failed voting power read stops up and down votes, but removals still run', async () => {
    readVotingPower.mockRejectedValue(new Error('rpc'));
    remove.mockResolvedValue({ outcome: 'written', previous: 'up' });
    const r = await run([
      { signalSlug: 'coh-1', vote: 'up' },
      { signalSlug: 'coh-2', vote: 'remove' },
      { signalSlug: 'coh-3', vote: 'down' },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.votingMode).toBeNull();
    expect(r.data.items.map((i) => [i.outcome, i.changed])).toEqual([
      ['voting_power_unavailable', false],
      ['ok', true],
      ['voting_power_unavailable', false],
    ]);
    expect(cast).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith({ signalId: 2, personId: 7 });
    // Items not tried spend no budget.
    expect(take).toHaveBeenCalledTimes(1);
  });

  it('asks the write rule with the signals:write scope, and its refusal stops everything', async () => {
    decide.mockResolvedValue({ ok: false, code: 'forbidden' });
    const r = await run([{ signalSlug: 'coh-1', vote: 'up' }]);
    expect(decide).toHaveBeenCalledWith(
      { id: 5, slug: 'alpha', web3SpaceId: 50 },
      expect.anything(),
      { scope: 'signals:write' },
      { readMembership: undefined },
    );
    expect(r).toMatchObject({ ok: false, code: 'forbidden' });
    expect(findSignals).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
  });

  it.each(['not_found', 'invalid_identity', 'access_check_failed'])(
    'passes the write rule refusal %s through (scope, grant, membership, wallet)',
    async (code) => {
      decide.mockResolvedValue({ ok: false, code });
      expect(await run([{ signalSlug: 'coh-1', vote: 'up' }])).toMatchObject({
        ok: false,
        code,
      });
      expect(cast).not.toHaveBeenCalled();
    },
  );

  it('without a wallet address nothing is voted', async () => {
    const r = await run(
      [{ signalSlug: 'coh-1', vote: 'up' }],
      caller({ address: null }),
    );
    expect(r).toMatchObject({ ok: false, code: 'invalid_identity' });
    expect(cast).not.toHaveBeenCalled();
  });

  it('an unknown space is not found', async () => {
    findSpace.mockResolvedValue(null);
    expect(await run([{ signalSlug: 'coh-1', vote: 'up' }])).toMatchObject({
      ok: false,
      code: 'not_found',
    });
  });

  it.each([
    [[]],
    [
      Array.from({ length: 21 }, (_, i) => ({
        signalSlug: `c${i}`,
        vote: 'up',
      })),
    ],
    [[{ signalSlug: 'coh-1', vote: 'remove', share: 50 }]],
    [[{ signalSlug: 'coh-1', vote: 'up', share: 0 }]],
    [[{ signalSlug: 'coh-1', vote: 'up', share: 101 }]],
    [
      [
        { signalSlug: 'coh-1', vote: 'up' },
        { signalSlug: 'coh-1', vote: 'down' },
      ],
    ],
  ])('refuses the input %j before any check', async (votes) => {
    const r = await run(votes);
    expect(r).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(findSpace).not.toHaveBeenCalled();
  });

  it('refuses a token without a client, or an origin for another client', async () => {
    const noClient = caller({
      via: { clientId: null, scopes: ['signals:write'], spaceGrants: null },
    });
    expect(
      await voteSignals(
        { spaceSlug: 'alpha', votes: [{ signalSlug: 'coh-1', vote: 'up' }] },
        ctx(noClient),
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(
      await voteSignals(
        { spaceSlug: 'alpha', votes: [{ signalSlug: 'coh-1', vote: 'up' }] },
        { actor: caller(), origin: appOrigin(), channelId: TEST_CHANNEL_ID },
        deps(),
      ),
    ).toMatchObject({ ok: false, code: 'forbidden' });
    expect(findSpace).not.toHaveBeenCalled();
  });
});
