import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const findSpace = vi.fn();
vi.mock('../../data-access/spaces', () => ({
  findSpaceHostFieldsBySlug: (_request: unknown, ...a: unknown[]) =>
    findSpace(...a),
}));
const decide = vi.fn();
vi.mock('../../access/write-access', () => ({
  decideSpaceWrite: (...a: unknown[]) => decide(...a),
}));
const findSignals = vi.fn();
const update = vi.fn();
const workflow = vi.fn();
const { BoardGone } = vi.hoisted(() => ({
  BoardGone: class UnknownBoardError extends Error {},
}));
vi.mock('../../data-access/signals', () => ({
  findSignalsInSpace: (_r: unknown, ...a: unknown[]) => findSignals(...a),
  updateSignalFields: (_r: unknown, ...a: unknown[]) => update(...a),
  readSignalWorkflowConfig: (_r: unknown, ...a: unknown[]) => workflow(...a),
  createSignalUnlessDuplicate: vi.fn(),
  UnknownBoardError: BoardGone,
}));
vi.mock('../../coherence/server/web3/get-member-voting-power', () => ({
  getMemberVotingPower: vi.fn(),
}));

import { updateSignal } from '../update-signal';
import { mcpClientOrigin } from '../../origin';

/** Any channel: the data modules are faked, so the id only has to be present. */
const TEST_CHANNEL_ID = 'test-channel';

const caller = (personId = 7) =>
  ({
    kind: 'user',
    person: { id: personId },
    address: '0x00000000000000000000000000000000000000aa',
    via: {
      clientId: 'https://client.example/meta.json',
      scopes: ['spaces:read', 'signals:write'],
      spaceGrants: null,
      clientName: 'Example AI',
    },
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
const run = (input: Record<string, unknown>, c = caller()) =>
  updateSignal(
    { spaceSlug: 'alpha', signalSlug: 'coh-1', ...input } as never,
    ctx(c),
    { rateLimiter: { take } },
  );

const signal = (over: Record<string, unknown> = {}) => ({
  id: 1,
  slug: 'coh-1',
  creatorId: 7,
  archived: false,
  type: 'Need',
  title: 'Old',
  description: 'Old text',
  tags: ['water'],
  board: 'general',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  findSpace.mockResolvedValue({ id: 5, slug: 'alpha', web3SpaceId: 50 });
  decide.mockResolvedValue({ ok: true });
  take.mockResolvedValue({ ok: true });
  findSignals.mockResolvedValue([signal()]);
  workflow.mockResolvedValue({
    boards: [
      { slug: 'general', name: 'General', position: 0, archived: false },
      { slug: 'ops', name: 'Ops', position: 1, archived: false },
      { slug: 'old', name: 'Old', position: 2, archived: true },
    ],
    statuses: [],
  });
  update.mockImplementation(async ({ patch }) => ({
    outcome: 'updated',
    // The store reports fields in its own fixed order.
    changed: [
      'title',
      'description',
      'tags',
      'type',
      'board',
      'archived',
    ].filter((k) => k in patch),
    // The row as the write left it: the stored signal with the patch applied.
    signal: {
      ...signal(),
      ...patch,
      updatedAt: new Date('2026-11-30T10:00:00Z'),
    },
  }));
});

describe('updateSignal', () => {
  it('the creator changes title, description, tags, type and board; only those are written', async () => {
    const r = await run({
      title: ' New ',
      description: 'New text',
      tags: ['a', 'A', 'ai signal', 'b'],
      type: 'Risk',
      board: 'ops',
    });
    expect(update).toHaveBeenCalledWith({
      signalId: 1,
      spaceId: 5,
      expectArchived: false,
      patch: {
        title: 'New',
        description: 'New text',
        tags: ['a', 'b'],
        type: 'Risk',
        board: 'ops',
      },
    });
    expect(take).toHaveBeenCalledWith('signals.update:test-channel:7');
    expect(r).toEqual({
      ok: true,
      data: {
        id: 1,
        spaceId: 5,
        slug: 'coh-1',
        spaceSlug: 'alpha',
        changed: ['title', 'description', 'tags', 'type', 'board'],
        title: 'New',
        description: 'New text',
        tags: ['a', 'b'],
        type: 'Risk',
        board: 'ops',
        archived: false,
        updatedAt: '2026-11-30T10:00:00.000Z',
      },
    });
  });

  it('keeps the reserved tag when the signal already has it, and never adds it', async () => {
    findSignals.mockResolvedValue([signal({ tags: ['AI Signal', 'x'] })]);
    await run({ tags: ['y'] });
    expect(update.mock.calls[0]![0].patch.tags).toEqual(['y', 'AI Signal']);
  });

  it('a member who is not the creator may move the signal to another board', async () => {
    findSignals.mockResolvedValue([signal({ creatorId: 3 })]);
    const r = await run({ board: 'ops' });
    expect(r.ok).toBe(true);
    expect(update.mock.calls[0]![0].patch).toEqual({ board: 'ops' });
  });

  it.each(['title', 'description', 'tags', 'type', 'archived'] as const)(
    'refuses %s from a non-creator, as a whole, naming the field',
    async (field) => {
      findSignals.mockResolvedValue([signal({ creatorId: 3 })]);
      const value =
        field === 'tags'
          ? ['x']
          : field === 'type'
          ? 'Risk'
          : field === 'archived'
          ? true
          : 'x';
      const r = await run({ board: 'ops', [field]: value });
      expect(r).toMatchObject({ ok: false, code: 'creator_only', field });
      expect(update).not.toHaveBeenCalled();
      expect(take).not.toHaveBeenCalled();
    },
  );

  it('the creator archives and unarchives', async () => {
    expect((await run({ archived: true })).ok).toBe(true);
    findSignals.mockResolvedValue([signal({ archived: true })]);
    const r = await run({ archived: false });
    expect(r.ok).toBe(true);
    expect(update.mock.calls[1]![0]).toMatchObject({
      expectArchived: true,
      patch: { archived: false },
    });
  });

  it('an archived signal cannot be changed until it is unarchived on its own', async () => {
    findSignals.mockResolvedValue([signal({ archived: true })]);
    for (const input of [
      { title: 'New' },
      { board: 'ops' },
      { archived: false, title: 'New' },
    ]) {
      expect(await run(input)).toMatchObject({ ok: false, code: 'archived' });
    }
    expect(update).not.toHaveBeenCalled();
  });

  it('refuses an unknown or archived board, naming the field', async () => {
    for (const board of ['nope', 'old']) {
      expect(await run({ board })).toMatchObject({
        ok: false,
        code: 'invalid_input',
        field: 'board',
      });
    }
    expect(update).not.toHaveBeenCalled();
  });

  it('a signal of another space (or an unknown slug) is not found', async () => {
    findSignals.mockResolvedValue([]);
    expect(await run({ title: 'x' })).toMatchObject({
      ok: false,
      code: 'not_found',
    });
    expect(findSignals).toHaveBeenCalledWith({ spaceId: 5, slugs: ['coh-1'] });
  });

  it('a change made meanwhile is a conflict and nothing is reported as written', async () => {
    update.mockResolvedValue({ outcome: 'conflict' });
    expect(await run({ title: 'x' })).toMatchObject({
      ok: false,
      code: 'conflict',
    });
  });

  it('an unchanged edit reports no changed field and no time', async () => {
    update.mockResolvedValue({
      outcome: 'unchanged',
      signal: { ...signal(), updatedAt: new Date('2026-11-01T00:00:00Z') },
    });
    const r = await run({ title: 'Old' });
    expect(r.ok && r.data).toMatchObject({ changed: [], updatedAt: null });
  });

  it('reports the signal as the write left it, not as it was read before', async () => {
    // Someone moved the signal to `ops` between the lookup and this title edit.
    update.mockResolvedValue({
      outcome: 'updated',
      changed: ['title'],
      signal: {
        ...signal(),
        title: 'New',
        board: 'ops',
        updatedAt: new Date('2026-11-30T10:00:00Z'),
      },
    });
    const r = await run({ title: 'New' });
    expect(r.ok && r.data).toMatchObject({ title: 'New', board: 'ops' });
  });

  it('a board archived between the check and the write is refused as an unknown board', async () => {
    update.mockRejectedValue(new BoardGone());
    expect(await run({ board: 'ops' })).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'board',
    });
  });

  it('the rate limit refuses after the checks and writes nothing', async () => {
    take.mockResolvedValue({ ok: false, retryAfterSeconds: 12 });
    expect(await run({ title: 'x' })).toMatchObject({
      ok: false,
      code: 'rate_limited',
      retryAfterSeconds: 12,
    });
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    'forbidden',
    'not_found',
    'invalid_identity',
    'access_check_failed',
  ])(
    'the write rule refusal %s stops the call (scope, grant, membership)',
    async (code) => {
      decide.mockResolvedValue({ ok: false, code });
      expect(await run({ title: 'x' })).toMatchObject({ ok: false, code });
      expect(findSignals).not.toHaveBeenCalled();
      expect(take).not.toHaveBeenCalled();
    },
  );

  it.each([
    [{}],
    [{ title: '' }],
    [{ title: 'x'.repeat(51) }],
    [{ type: 'Trend' }],
    [{ type: 'Impact' }],
    [{ tags: Array.from({ length: 11 }, (_, i) => `t${i}`) }],
    [{ status: 'done' }],
    [{ priority: 'high' }],
    // A valid field with an unsupported one: refused as a whole, not applied in part.
    [{ title: 'New', priority: 'high' }],
    [{ board: 'ops', status: 'done' }],
  ])('refuses the input %j (no hidden field can be set)', async (input) => {
    expect(await run(input)).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
    expect(update).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
  });
});

describe('updateSignal unknown fields (#2775 review)', () => {
  it('names the rule for an unsupported field', async () => {
    expect(await run({ title: 'New', priority: 'high' })).toMatchObject({
      ok: false,
      code: 'invalid_input',
      field: 'unknown',
      message: expect.stringMatching(/Only these fields can be changed/),
    });
  });
});
