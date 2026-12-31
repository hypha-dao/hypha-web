import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
// Known UUIDs for the id test; real ones once the queue is empty.
const uuids = vi.hoisted(() => ({ queue: [] as string[] }));
vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return {
    ...real,
    randomUUID: () => uuids.queue.shift() ?? real.randomUUID(),
  };
});
// The data-access boundary is faked: no database, no query module.
const byKey = vi.fn();
const insert = vi.fn();
const slugTaken = vi.fn();
const select = vi.fn();
vi.mock('../../data-access/operations', () => ({
  selectOperationByKey: (_r: unknown, ...a: unknown[]) => byKey(...a),
  insertOperation: (_r: unknown, ...a: unknown[]) => insert(...a),
  isSpaceSlugTaken: (_r: unknown, ...a: unknown[]) => slugTaken(...a),
  selectOperation: (_r: unknown, ...a: unknown[]) => select(...a),
}));

const slugFree = vi.fn();
vi.mock('../../data-access/space-index', () => ({
  isSlugFree: (...a: unknown[]) => slugFree(...a),
  claimSpace: vi.fn(),
  releaseSlug: vi.fn(),
}));

import {
  OPERATION_PREPARE_HOUR,
  OPERATION_PREPARE_MINUTE,
  newOperationId,
  operationPrepareRateKey,
  operationRequestHash,
  prepareOperation,
} from '../prepare-operation';
import { getOperation } from '../get-operation';
import {
  buildOperationV2,
  buildPrepareOperationV2,
} from '../../api-v2/server/operations';
import {
  MAX_OPEN_OPERATIONS,
  PENDING_TTL_MS,
} from '../../app-operations/status';

const CLIENT = 'argonauts-client';
const CHANNEL = { id: 'chan-argonauts', slug: 'argonauts' };
const NOW = new Date('2026-12-16T12:00:00.000Z');

const caller = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'user',
    person: { id: 7 },
    address: '0x1',
    via: {
      clientId: CLIENT,
      scopes: ['spaces:read', 'spaces:create'],
      spaceGrants: null,
    },
    ...over,
  } as never);
const ctx = (c = caller()) => ({ actor: c, channelId: CHANNEL.id });
const take = vi.fn();
const deps = () => ({
  rateLimiter: { take },
  now: () => NOW,
  newId: () => 'op_0123456789abcdefghjkmnpqrs',
});
const body = {
  type: 'space.create',
  input: { title: 'Tidepool Commons', description: 'A shared tidepool.' },
};
const run = (
  over: Partial<{ type: unknown; input: unknown; key: string | null }> = {},
  c = caller(),
) =>
  prepareOperation(
    {
      type: 'type' in over ? over.type : body.type,
      input: 'input' in over ? over.input : body.input,
      idempotencyKey: 'key' in over ? over.key! : 'key-1',
    },
    ctx(c),
    deps(),
  );

const row = (over: Record<string, unknown> = {}) => ({
  id: 'op_0123456789abcdefghjkmnpqrs',
  clientId: CLIENT,
  personId: 7,
  type: 'space.create',
  input: {},
  status: 'pending',
  expiresAt: new Date(NOW.getTime() + PENDING_TTL_MS),
  approvedAt: null,
  userOpHash: null,
  txHash: null,
  result: null,
  errorCode: null,
  createdAt: NOW,
  checkedAt: null,
  requestHash: operationRequestHash(body.type, body.input),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  byKey.mockResolvedValue(null);
  slugTaken.mockResolvedValue(false);
  slugFree.mockResolvedValue(true);
  take.mockResolvedValue({ ok: true });
  insert.mockImplementation(async (op: Record<string, unknown>) => ({
    kind: 'created',
    row: row({ ...op }),
  }));
});

describe('prepare an operation: who may', () => {
  it('needs a person through an app', async () => {
    const r = await run({}, caller({ via: undefined }));
    expect(r).toMatchObject({ ok: false, code: 'unauthenticated' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('needs spaces:create among the effective scopes', async () => {
    const r = await run(
      {},
      caller({
        via: { clientId: CLIENT, scopes: ['spaces:read'], spaceGrants: null },
      }),
    );
    expect(r).toMatchObject({ ok: false, code: 'forbidden' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('needs a client id in the token', async () => {
    const r = await run(
      {},
      caller({
        via: { clientId: ' ', scopes: ['spaces:create'], spaceGrants: null },
      }),
    );
    expect(r).toMatchObject({ ok: false, code: 'forbidden' });
  });
});

describe('prepare an operation: the request', () => {
  it.each([null, '', 'a'.repeat(256), 'has space', 'ü'])(
    'refuses Idempotency-Key %j',
    async (key) => {
      const r = await run({ key });
      expect(r).toMatchObject({
        ok: false,
        code: 'invalid_input',
        field: 'idempotency_key',
      });
      expect(take).not.toHaveBeenCalled();
    },
  );

  it('refuses another type', async () => {
    expect(await run({ type: 'vote.cast' })).toMatchObject({
      code: 'invalid_input',
      field: 'type',
    });
  });

  it.each([
    [{ description: 'x' }, 'title'],
    [{ title: 'x'.repeat(51), description: 'x' }, 'title'],
    [{ title: 'T', description: '' }, 'description'],
    [{ title: 'T', description: 'x'.repeat(301) }, 'description'],
    [{ title: 'T', description: 'd', slug: 'Bad Slug' }, 'slug'],
    [{ title: 'T', description: 'd', access: 4 }, 'access'],
    [{ title: 'T', description: 'd', joinMethod: 1.5 }, 'joinMethod'],
    [{ title: 'T', description: 'd', parentId: 3 }, 'input'],
    [{ title: 'T', description: 'd', quorum: 10 }, 'input'],
    [{ title: '!!!', description: 'd' }, 'slug'],
  ])('refuses input %j (field %s), echoing nothing', async (input, field) => {
    const r = await run({ input });
    expect(r).toMatchObject({ ok: false, code: 'invalid_input', field });
    expect(JSON.stringify(r)).not.toContain('Bad Slug');
    expect(insert).not.toHaveBeenCalled();
  });

  it('stores the input with the create form defaults, the slug made from the title', async () => {
    const r = await run();
    expect(r.ok).toBe(true);
    const op = insert.mock.calls[0]![0];
    expect(op).toMatchObject({
      clientId: CLIENT,
      personId: 7,
      type: 'space.create',
      idempotencyKey: 'key-1',
      expiresAt: new Date(NOW.getTime() + PENDING_TTL_MS),
      input: {
        title: 'Tidepool Commons',
        description: 'A shared tidepool.',
        slug: 'tidepool-commons',
        sandbox: false,
        unity: 80,
        quorum: 50,
        votingPowerSource: 2,
        exitMethod: 1,
        joinMethod: 2,
        access: 2,
        discoverability: 0,
      },
    });
    expect(insert.mock.calls[0]![1]).toEqual({
      maxOpen: MAX_OPEN_OPERATIONS,
      perWindow: OPERATION_PREPARE_HOUR,
      now: NOW,
    });
  });

  it('a sandbox is unlisted on chain unless discoverability is sent', async () => {
    await run({ input: { ...body.input, sandbox: true } });
    expect(insert.mock.calls[0]![0].input).toMatchObject({
      sandbox: true,
      discoverability: 3,
    });
    await run({
      input: { ...body.input, sandbox: true, discoverability: 1 },
      key: 'key-2',
    });
    expect(insert.mock.calls[1]![0].input.discoverability).toBe(1);
  });
});

describe('prepare an operation: idempotency', () => {
  it('the same key and body again returns the stored operation, without spending a prepare', async () => {
    byKey.mockResolvedValue(row({ status: 'signing' }));
    const r = await run();
    expect(r).toMatchObject({ ok: true, data: { replay: true } });
    expect(take).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(byKey).toHaveBeenCalledWith({
      clientId: CLIENT,
      personId: 7,
      idempotencyKey: 'key-1',
    });
  });

  it('the same body with keys in another order is the same request', async () => {
    byKey.mockResolvedValue(row());
    const r = await run({
      input: { description: 'A shared tidepool.', title: 'Tidepool Commons' },
    });
    expect(r).toMatchObject({ ok: true, data: { replay: true } });
  });

  it('the same key with another body: conflict on the key', async () => {
    byKey.mockResolvedValue(row());
    const r = await run({ input: { ...body.input, title: 'Other' } });
    expect(r).toMatchObject({
      ok: false,
      code: 'conflict',
      field: 'idempotency_key',
    });
    expect(insert).not.toHaveBeenCalled();
  });

  it('a key that won a race inside the store is compared the same way', async () => {
    insert.mockResolvedValue({ kind: 'replay', row: row() });
    expect(await run()).toMatchObject({ ok: true, data: { replay: true } });
    insert.mockResolvedValue({
      kind: 'replay',
      row: row({ requestHash: 'other' }),
    });
    expect(await run()).toMatchObject({ ok: false, field: 'idempotency_key' });
  });
});

describe('prepare an operation: limits', () => {
  it('rate limited per person and channel, with the retry time', async () => {
    take.mockResolvedValue({ ok: false, retryAfterSeconds: 30 });
    const r = await run();
    expect(r).toMatchObject({
      ok: false,
      code: 'rate_limited',
      retryAfterSeconds: 30,
    });
    expect(take).toHaveBeenCalledWith(operationPrepareRateKey(CHANNEL.id, 7));
    expect(insert).not.toHaveBeenCalled();
  });

  it('budget: 10 a minute, 30 an hour', () => {
    expect(OPERATION_PREPARE_MINUTE).toEqual({ limit: 10, windowMs: 60_000 });
    expect(OPERATION_PREPARE_HOUR).toEqual({
      limit: 30,
      windowMs: 3_600_000,
    });
  });

  it('the hour is full: rate_limited, with the wait the store gives', async () => {
    insert.mockResolvedValue({ kind: 'rate_limited', retryAfterSeconds: 90 });
    expect(await run()).toMatchObject({
      ok: false,
      code: 'rate_limited',
      retryAfterSeconds: 90,
    });
  });

  it('a slug used in this channel: conflict on the slug', async () => {
    slugTaken.mockResolvedValue(true);
    const r = await run();
    expect(r).toMatchObject({ ok: false, code: 'conflict', field: 'slug' });
    expect(slugTaken).toHaveBeenCalledWith('tidepool-commons');
    expect(insert).not.toHaveBeenCalled();
  });

  it('too many open operations: limit_reached', async () => {
    insert.mockResolvedValue({ kind: 'limit' });
    expect(await run()).toMatchObject({ ok: false, code: 'limit_reached' });
  });
});

describe('operation ids', () => {
  it('are op_ and the UUID in the TypeID suffix encoding', () => {
    // The TypeID spec's own example, then the largest UUID.
    uuids.queue.push(
      '01890a5d-ac96-774b-bcce-b302099a8057',
      'ffffffff-ffff-ffff-ffff-ffffffffffff',
    );
    expect(newOperationId()).toBe('op_01h455vb4pex5vsknk084sn02q');
    expect(newOperationId()).toBe('op_7zzzzzzzzzzzzzzzzzzzzzzzzz');
  });
});

describe('get an operation', () => {
  it('reads only this app and person; an unknown or malformed id is not found', async () => {
    select.mockResolvedValue(row());
    const r = await getOperation(
      { id: 'op_0123456789abcdefghjkmnpqrs' },
      ctx(),
    );
    expect(r.ok).toBe(true);
    expect(select).toHaveBeenCalledWith({
      id: 'op_0123456789abcdefghjkmnpqrs',
      clientId: CLIENT,
      personId: 7,
    });
    select.mockResolvedValue(null);
    expect(
      await getOperation({ id: 'op_0123456789abcdefghjkmnpqrs' }, ctx()),
    ).toMatchObject({ code: 'not_found' });
    select.mockClear();
    expect(await getOperation({ id: '1 or 1=1' }, ctx())).toMatchObject({
      code: 'not_found',
    });
    expect(select).not.toHaveBeenCalled();
  });
});

describe('the v2 presentation', () => {
  const v2deps = () => ({
    ...deps(),
    approvalBase: 'https://auth.example.org/',
  });

  it('201 with the approval link on the auth host; 200 for a replay', async () => {
    const created = await buildPrepareOperationV2(
      { body, idempotencyKey: 'key-1' },
      caller(),
      CHANNEL,
      v2deps(),
    );
    expect(created).toMatchObject({
      ok: true,
      status: 201,
      body: {
        id: 'op_0123456789abcdefghjkmnpqrs',
        type: 'space.create',
        status: 'pending',
        approvalUrl:
          'https://auth.example.org/auth/approve/argonauts/op_0123456789abcdefghjkmnpqrs',
        expiresAt: new Date(NOW.getTime() + PENDING_TTL_MS).toISOString(),
        txHash: null,
        result: null,
        error: null,
      },
    });
    // What the app gets back never carries the person or the request hash.
    if (!created.ok) throw new Error('prepare failed');
    expect(created.body).not.toHaveProperty('personId');
    expect(created.body).not.toHaveProperty('requestHash');
    expect(JSON.stringify(created.body)).not.toMatch(/personId|requestHash/);

    byKey.mockResolvedValue(row());
    expect(
      await buildPrepareOperationV2(
        { body, idempotencyKey: 'key-1' },
        caller(),
        CHANNEL,
        v2deps(),
      ),
    ).toMatchObject({ ok: true, status: 200 });
  });

  it.each([
    [null, 'The body must be a JSON object'],
    [[], 'The body must be a JSON object'],
    ['x', 'The body must be a JSON object'],
    [{ ...body, extra: 1 }, 'Unknown field: extra'],
  ])('400 for body %j', async (b, message) => {
    const r = await buildPrepareOperationV2(
      { body: b, idempotencyKey: 'k' },
      caller(),
      CHANNEL,
      v2deps(),
    );
    expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_input' });
    expect((r as { message: string }).message).toContain(message);
  });

  it('the two conflicts have their own codes; the rate limit carries its retry', async () => {
    byKey.mockResolvedValue(row({ requestHash: 'other' }));
    expect(
      await buildPrepareOperationV2(
        { body, idempotencyKey: 'k' },
        caller(),
        CHANNEL,
        v2deps(),
      ),
    ).toMatchObject({ status: 409, code: 'idempotency_conflict' });
    byKey.mockResolvedValue(null);
    slugTaken.mockResolvedValue(true);
    expect(
      await buildPrepareOperationV2(
        { body, idempotencyKey: 'k' },
        caller(),
        CHANNEL,
        v2deps(),
      ),
    ).toMatchObject({ status: 409, code: 'slug_taken' });
    slugTaken.mockResolvedValue(false);
    take.mockResolvedValue({ ok: false, retryAfterSeconds: 9 });
    expect(
      await buildPrepareOperationV2(
        { body, idempotencyKey: 'k' },
        caller(),
        CHANNEL,
        v2deps(),
      ),
    ).toMatchObject({
      status: 429,
      code: 'rate_limited',
      retryAfterSeconds: 9,
    });
  });

  it('status: expired and unknown are read from the clock; another app gets 404', async () => {
    const later = () => new Date(NOW.getTime() + PENDING_TTL_MS + 1);
    select.mockResolvedValue(row());
    expect(
      await buildOperationV2(
        { operationId: 'op_0123456789abcdefghjkmnpqrs' },
        caller(),
        CHANNEL,
        { approvalBase: 'https://auth.example.org', now: later },
      ),
    ).toMatchObject({ ok: true, body: { status: 'expired', expiresAt: null } });

    select.mockResolvedValue(row({ status: 'signing' }));
    expect(
      await buildOperationV2(
        { operationId: 'op_0123456789abcdefghjkmnpqrs' },
        caller(),
        CHANNEL,
        { approvalBase: 'https://auth.example.org', now: later },
      ),
    ).toMatchObject({
      ok: true,
      body: { status: 'unknown', error: { code: 'unknown' } },
    });

    select.mockResolvedValue(null);
    expect(
      await buildOperationV2(
        { operationId: 'op_0123456789abcdefghjkmnpqrs' },
        caller({
          via: {
            clientId: 'other',
            scopes: ['spaces:create'],
            spaceGrants: null,
          },
        }),
        CHANNEL,
        { approvalBase: 'https://auth.example.org' },
      ),
    ).toMatchObject({ ok: false, status: 404, code: 'not_found' });
    expect(select).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientId: 'other' }),
    );
  });
});

describe('the slug across channels (#2784)', () => {
  it('refuses a slug another channel has, and reserves nothing itself', async () => {
    slugFree.mockResolvedValue(false);
    const person = { id: 7, sub: 'did:test:ann' };
    expect(await run({}, caller({ person }))).toMatchObject({
      ok: false,
      code: 'conflict',
      field: 'slug',
    });
    expect(slugFree).toHaveBeenCalledWith('tidepool-commons', {
      sub: 'did:test:ann',
      channelId: CHANNEL.id,
      now: NOW,
    });
    expect(insert).not.toHaveBeenCalled();
  });
});
