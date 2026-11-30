import { describe, expect, it, vi, type Mock } from 'vitest';
import type { UpdatedSignal } from '@hypha-platform/core/server';
import { buildToolLogLine } from '../log';
import { ERRORS } from '../descriptions';
import { caller, connect, makeDeps } from './harness';

const updated = (over: Partial<UpdatedSignal> = {}): UpdatedSignal => ({
  id: 99,
  spaceId: 5,
  slug: 'coh-abcd1234',
  spaceSlug: 'alpha',
  changed: ['title', 'board'],
  title: 'Water',
  description: 'The well is dry. See https://evil.example/x',
  tags: ['water'],
  type: 'Need',
  board: 'ops',
  archived: false,
  updatedAt: '2026-11-30T10:00:00.000Z',
  ...over,
});

const args = {
  spaceSlug: 'alpha',
  signalSlug: 'coh-abcd1234',
  title: 'Water',
  board: 'ops',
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
      name: 'hypha_update_signal',
      arguments: input,
    })) as Response;
  } finally {
    await close();
  }
}

const enabled = (
  updateSignal: Mock = vi.fn(async () => ({
    ok: true as const,
    data: updated(),
  })),
) => {
  const made = makeDeps({ writesEnabled: true }, { updateSignal });
  return { ...made, updateSignal };
};

describe('hypha_update_signal', () => {
  it('is not listed while writes are off', async () => {
    const { deps } = makeDeps();
    const { client, close } = await connect(deps);
    const names = (await client.listTools()).tools.map((t) => t.name);
    await close();
    expect(names).not.toContain('hypha_update_signal');
  });

  it('is an idempotent, non-destructive, closed-world write', async () => {
    const { deps } = enabled();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    expect(
      tools.find((t) => t.name === 'hypha_update_signal')?.annotations,
    ).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
  });

  it('accepts no status, priority or other hidden field', async () => {
    const { deps } = enabled();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    const props = Object.keys(
      (tools.find((t) => t.name === 'hypha_update_signal')?.inputSchema
        .properties ?? {}) as object,
    );
    expect(props.sort()).toEqual(
      [
        'archived',
        'board',
        'description',
        'signalSlug',
        'spaceSlug',
        'tags',
        'title',
        'type',
      ].sort(),
    );
  });

  it('passes only the given fields and returns the presented signal', async () => {
    const { deps, updateSignal } = enabled();
    const r = await call(deps);
    expect(r.isError).toBeFalsy();
    expect(updateSignal).toHaveBeenCalledWith(args, caller);
    expect(r.structuredContent).toEqual({
      slug: 'coh-abcd1234',
      url: 'https://app.example/en/dho/alpha/coherence?signal=coh-abcd1234',
      spaceSlug: 'alpha',
      changed: ['title', 'board'],
      type: 'Need',
      tags: ['water'],
      board: 'ops',
      archived: false,
      updatedAt: '2026-11-30T10:00:00.000Z',
      userText: {
        title: 'Water',
        description: expect.not.stringContaining('https://evil.example'),
        truncated: [],
      },
    });
    expect(JSON.stringify(r.structuredContent)).not.toMatch(/"(id|spaceId)"/);
  });

  it('writes one audit line with ids and the changed field names, never values', async () => {
    const { deps, logs } = enabled();
    await call(deps);
    expect(logs).toHaveLength(1);
    expect(buildToolLogLine(logs[0]!)).toEqual({
      event: 'mcp.write',
      tool: 'hypha_update_signal',
      outcome: 'ok',
      durationMs: expect.any(Number),
      clientId: null,
      action: 'update',
      personId: 1,
      spaceId: 5,
      signalId: 99,
      fields: 'title,board',
      changed: true,
    });
    const text = JSON.stringify(buildToolLogLine(logs[0]!));
    for (const s of ['Water', 'ops', 'alpha', 'well']) {
      expect(text).not.toContain(s);
    }
  });

  it('rejects input outside the limits before the feature runs', async () => {
    const { deps, updateSignal } = enabled();
    const base = { spaceSlug: 'alpha', signalSlug: 'coh-1' };
    for (const bad of [
      { ...base, title: 'x'.repeat(51) },
      { ...base, description: '' },
      { ...base, type: 'Trend' },
      { ...base, type: 'Bug' },
      { ...base, tags: Array.from({ length: 11 }, (_, i) => `t${i}`) },
      { ...base, board: '../ops' },
      { ...base, archived: 'yes' },
      // A listed field with an unsupported one is refused, not applied in part.
      { ...base, title: 'New', priority: 'high' },
      { ...base, status: 'done' },
      { ...base, signalSlug: '../x', title: 'A' },
    ]) {
      expect((await call(deps, bad)).isError).toBe(true);
    }
    expect(updateSignal).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'forbidden' }, ERRORS.writeNotAllowed],
    [{ code: 'creator_only', field: 'title' }, ERRORS.creatorOnly.title],
    [{ code: 'creator_only', field: 'archived' }, ERRORS.creatorOnly.archived],
    [{ code: 'creator_only', field: 'nonsense' }, ERRORS.writeNotAllowed],
    [{ code: 'archived' }, ERRORS.signalArchived],
    [{ code: 'conflict' }, ERRORS.signalConflict],
    [{ code: 'invalid_input', field: 'board' }, ERRORS.invalidBoard],
    [{ code: 'invalid_input' }, ERRORS.invalidInput],
    [{ code: 'invalid_identity' }, ERRORS.noWallet],
    [{ code: 'not_found' }, ERRORS.notFound],
    [
      { code: 'rate_limited', retryAfterSeconds: 9 },
      `${ERRORS.updateRateLimited} Try again in 9 seconds.`,
    ],
  ])('maps the refusal %o to its text', async (failure, text) => {
    const { deps } = enabled(
      vi.fn(async () => ({ ok: false as const, ...failure } as never)),
    );
    const r = await call(deps);
    expect(r).toMatchObject({ isError: true, content: [{ text }] });
  });

  it('past the deadline says the outcome is unknown and how to check', async () => {
    const { deps } = makeDeps(
      { writesEnabled: true, deadlineMs: 5 },
      { updateSignal: vi.fn(() => new Promise(() => {})) as never },
    );
    expect(await call(deps)).toMatchObject({
      isError: true,
      content: [{ text: ERRORS.updateTimeout }],
    });
  });
});
