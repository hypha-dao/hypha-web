import { describe, expect, it, vi, type Mock } from 'vitest';
import type { VotedSignals } from '@hypha-platform/core/server';
import { buildToolLogLine } from '../log';
import { ERRORS } from '../descriptions';
import { caller, connect, makeDeps } from './harness';

const totals = {
  upCount: 2,
  downCount: 1,
  netVoterCount: 1,
  totalVotingPower: '5',
  votingPowerDecimals: 0,
};

const voted = (): VotedSignals => ({
  spaceId: 5,
  spaceSlug: 'alpha',
  votingMode: 'token',
  items: [
    {
      signalSlug: 'coh-1',
      signalId: 101,
      outcome: 'ok',
      changed: true,
      vote: 'up',
      share: 50,
      upvotes: totals,
    },
    {
      signalSlug: 'coh-2',
      signalId: 102,
      outcome: 'archived',
      changed: false,
      vote: null,
      share: null,
      upvotes: totals,
    },
    {
      signalSlug: 'coh-3',
      signalId: null,
      outcome: 'not_found',
      changed: false,
      vote: null,
      share: null,
      upvotes: null,
    },
  ],
  counts: { ok: 1, unchanged: 0, failed: 2 },
});

const args = {
  spaceSlug: 'alpha',
  votes: [
    { signalSlug: 'coh-1', vote: 'up', share: 50 },
    { signalSlug: 'coh-2', vote: 'down' },
    { signalSlug: 'coh-3', vote: 'remove' },
  ],
};

type Response = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
};

async function call(
  deps: ReturnType<typeof makeDeps>['deps'],
  input: Record<string, unknown> = args,
): Promise<Response> {
  const { client, close } = await connect(deps);
  try {
    return (await client.callTool({
      name: 'hypha_vote_signal',
      arguments: input,
    })) as Response;
  } finally {
    await close();
  }
}

const enabled = (
  voteSignals: Mock = vi.fn(async () => ({ ok: true as const, data: voted() })),
) => {
  const made = makeDeps({ writesEnabled: true }, { voteSignals });
  return { ...made, voteSignals };
};

describe('hypha_vote_signal', () => {
  it('is not listed while writes are off', async () => {
    const { deps } = makeDeps();
    const { client, close } = await connect(deps);
    const names = (await client.listTools()).tools.map((t) => t.name);
    await close();
    expect(names).not.toContain('hypha_vote_signal');
  });

  it('is listed last, as a non-idempotent, non-destructive, closed-world write', async () => {
    const { deps } = enabled();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    expect(tools.at(-1)?.name).toBe('hypha_vote_signal');
    expect(tools.at(-1)?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    });
  });

  it('passes the votes to the feature and reports each item, with links only to existing signals', async () => {
    const { deps, voteSignals } = enabled();
    const r = await call(deps);
    expect(r.isError).toBeFalsy();
    expect(voteSignals).toHaveBeenCalledWith(args, caller);
    expect(r.structuredContent).toEqual({
      spaceSlug: 'alpha',
      votingMode: 'token',
      items: [
        {
          signalSlug: 'coh-1',
          url: 'https://app.example/en/dho/alpha/coherence?signal=coh-1',
          outcome: 'ok',
          changed: true,
          vote: 'up',
          share: 50,
          upvotes: totals,
        },
        {
          signalSlug: 'coh-2',
          url: 'https://app.example/en/dho/alpha/coherence?signal=coh-2',
          outcome: 'archived',
          changed: false,
          vote: null,
          share: null,
          upvotes: totals,
        },
        {
          signalSlug: 'coh-3',
          url: null,
          outcome: 'not_found',
          changed: false,
          vote: null,
          share: null,
          upvotes: null,
        },
      ],
      counts: { ok: 1, unchanged: 0, failed: 2 },
    });
    expect(JSON.stringify(r.structuredContent)).not.toMatch(
      /"(signalId|spaceId|personId)"|0x/,
    );
  });

  it('writes one audit line per item, with ids, the vote asked and the item outcome only', async () => {
    const { deps, logs } = enabled();
    await call(deps);
    expect(logs.map((l) => buildToolLogLine(l))).toEqual([
      expect.objectContaining({
        event: 'mcp.write',
        tool: 'hypha_vote_signal',
        outcome: 'ok',
        action: 'vote',
        personId: 1,
        spaceId: 5,
        signalId: 101,
        vote: 'up',
        changed: true,
        itemCount: 3,
      }),
      expect.objectContaining({
        outcome: 'archived',
        signalId: 102,
        vote: 'down',
        changed: false,
      }),
      expect.not.objectContaining({ signalId: expect.anything() }),
    ]);
    expect(buildToolLogLine(logs[2]!)).toMatchObject({
      outcome: 'not_found',
      vote: 'remove',
    });
    const text = JSON.stringify(logs.map((l) => buildToolLogLine(l)));
    for (const s of ['coh-', 'alpha', '0xabc']) expect(text).not.toContain(s);
  });

  it('rejects input outside the limits before the feature runs', async () => {
    const { deps, voteSignals } = enabled();
    const one = { signalSlug: 'coh-1', vote: 'up' };
    for (const bad of [
      { spaceSlug: 'alpha', votes: [] },
      {
        spaceSlug: 'alpha',
        votes: Array.from({ length: 21 }, (_, i) => ({
          signalSlug: `coh-${i}`,
          vote: 'up',
        })),
      },
      { spaceSlug: 'alpha', votes: [{ ...one, vote: 'sideways' }] },
      { spaceSlug: 'alpha', votes: [{ ...one, share: 0 }] },
      { spaceSlug: 'alpha', votes: [{ ...one, share: 101 }] },
      { spaceSlug: 'alpha', votes: [{ ...one, share: 2.5 }] },
      { spaceSlug: 'alpha', votes: [{ ...one, signalSlug: '../x' }] },
      { spaceSlug: '../alpha', votes: [one] },
    ]) {
      expect((await call(deps, bad)).isError).toBe(true);
    }
    expect(voteSignals).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'forbidden' }, ERRORS.writeNotAllowed],
    [{ code: 'invalid_identity' }, ERRORS.noWallet],
    [{ code: 'not_found' }, ERRORS.notFound],
    [{ code: 'invalid_input' }, ERRORS.invalidInput],
    [{ code: 'chain_read_failed' }, ERRORS.unavailable],
  ])('maps the whole-call refusal %o to its text', async (failure, text) => {
    const { deps, logs } = enabled(
      vi.fn(async () => ({ ok: false as const, ...failure } as never)),
    );
    const r = await call(deps);
    expect(r).toMatchObject({ isError: true, content: [{ text }] });
    expect(logs).toHaveLength(1);
    expect(buildToolLogLine(logs[0]!)).toMatchObject({
      event: 'mcp.write',
      outcome: failure.code,
    });
  });

  it('past the deadline says some votes may be recorded and how to check', async () => {
    const { deps } = makeDeps(
      { writesEnabled: true, deadlineMs: 5 },
      { voteSignals: vi.fn(() => new Promise(() => {})) as never },
    );
    const r = await call(deps);
    expect(r).toMatchObject({
      isError: true,
      content: [{ text: ERRORS.voteTimeout }],
    });
  });
});
