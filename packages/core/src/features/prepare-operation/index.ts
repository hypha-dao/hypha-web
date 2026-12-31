import 'server-only';

import { createHash, randomUUID } from 'node:crypto';

import type { ReadCtx } from '../../data-access/types';
import {
  insertOperation,
  isSpaceSlugTaken,
  selectOperationByKey,
} from '../../data-access/operations';
import { isSlugFree } from '../../data-access/space-index';
import { failure, type Failure } from '../../access/failure';
import { encodeTypeIdSuffix } from '../../coherence/signal-id';
import {
  MAX_OPEN_OPERATIONS,
  PENDING_TTL_MS,
  type OperationRow,
} from '../../app-operations/status';
import { parseSpaceCreateInput } from '../../app-operations/space-create';
import type { WriteRateLimiter, RateWindow } from '../write-guards';

/** The scope that lets an app prepare a Space (#3010); the person still approves and signs it. */
export const SPACES_CREATE_SCOPE = 'spaces:create';

export const OPERATION_TYPES = ['space.create'] as const;

/**
 * Prepares: at most 10 a minute and 30 an hour per person in a channel, across the person's apps and
 * every instance of the server. Each one asks the person to approve something, so the budget only
 * stops a loop. The minute counts attempts, in the rate limiter the caller gives. The hour counts the
 * operations stored in the channel's database, so a refused attempt does not use it up.
 */
export const OPERATION_PREPARE_MINUTE: RateWindow = {
  limit: 10,
  windowMs: 60_000,
};
export const OPERATION_PREPARE_HOUR: RateWindow = {
  limit: 30,
  windowMs: 3_600_000,
};

/** The key of one person's prepare budget. Ids only, never a name. */
export const operationPrepareRateKey = (channelId: string, personId: number) =>
  `operations.prepare:${channelId}:${personId}`;

/** An `Idempotency-Key`: 1 to 255 visible ASCII characters. */
const IDEMPOTENCY_KEY = /^[\x21-\x7e]{1,255}$/;

/** The id of a new operation: `op_` and a random UUID in the TypeID suffix encoding. */
export function newOperationId(): string {
  return `op_${encodeTypeIdSuffix(randomUUID())}`;
}

/** JSON with object keys sorted at every level, so the same body always hashes the same. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export function operationRequestHash(type: string, input: unknown): string {
  return createHash('sha256').update(canonical({ type, input })).digest('hex');
}

export type PrepareOperationInput = {
  type: unknown;
  input: unknown;
  idempotencyKey: string | null;
};

export type PreparedOperation = {
  row: OperationRow;
  /** True when the key was seen before with the same body: nothing new was stored. */
  replay: boolean;
};

export type PrepareOperationDeps = {
  rateLimiter: WriteRateLimiter;
  now?: () => Date;
  newId?: () => string;
};

/**
 * Feature function "prepare an operation" (#3010) for a person through an app. In order: a person
 * with an app in the token and the `spaces:create` scope; the `Idempotency-Key`; the type and its
 * input (validated as the Hypha app validates a new Space, defaults applied); a key seen before
 * returns its operation for the same body and is refused for a different one; one attempt from the
 * person's minute; the slug free in every channel (the Space-to-channel index, #2784); then the
 * record, which keeps to the person's hour, ends older pending operations of the same type and keeps at
 * most five open. The slug
 * is only checked here and reserved when the person approves, so an app cannot hold slugs by
 * preparing. Nothing touches the chain: the person approves and signs it on the Hypha page.
 */
export async function prepareOperation(
  input: PrepareOperationInput,
  ctx: ReadCtx,
  deps: PrepareOperationDeps,
): Promise<{ ok: true; data: PreparedOperation } | Failure> {
  const caller = ctx.actor;
  if (caller.kind !== 'user' || !caller.via) {
    return failure('unauthenticated', 'A verified user is required.');
  }
  const clientId = caller.via.clientId?.trim();
  if (!clientId || !caller.via.scopes.includes(SPACES_CREATE_SCOPE)) {
    return failure('forbidden', 'This app was not allowed to create Spaces.');
  }
  const personId = caller.person.id;

  const key = input.idempotencyKey?.trim() ?? '';
  if (!IDEMPOTENCY_KEY.test(key)) {
    return failure(
      'invalid_input',
      'The Idempotency-Key header is required: 1 to 255 visible ASCII characters.',
      { field: 'idempotency_key' },
    );
  }
  if (input.type !== 'space.create') {
    return failure(
      'invalid_input',
      `The type must be one of: ${OPERATION_TYPES.join(', ')}.`,
      { field: 'type' },
    );
  }
  const parsed = parseSpaceCreateInput(input.input);
  if (!parsed.ok) {
    return failure('invalid_input', parsed.message, { field: parsed.field });
  }

  const request = { actor: caller, channelId: ctx.channelId };
  const requestHash = operationRequestHash(input.type, input.input);
  const replayOrConflict = (row: OperationRow & { requestHash: string }) =>
    row.requestHash === requestHash
      ? ({ ok: true, data: { row, replay: true } } as const)
      : failure(
          'conflict',
          'This Idempotency-Key was used with a different request.',
          { field: 'idempotency_key' },
        );

  const seen = await selectOperationByKey(request, {
    clientId,
    personId,
    idempotencyKey: key,
  });
  if (seen) return replayOrConflict(seen);

  const rate = await deps.rateLimiter.take(
    operationPrepareRateKey(ctx.channelId, personId),
  );
  if (!rate.ok) {
    return failure('rate_limited', 'Too many operations prepared.', {
      retryAfterSeconds: rate.retryAfterSeconds,
    });
  }

  const now = deps.now?.() ?? new Date();
  const sub = caller.person.sub ?? null;
  if (
    (await isSpaceSlugTaken(request, parsed.input.slug)) ||
    !(await isSlugFree(parsed.input.slug, {
      sub,
      channelId: ctx.channelId,
      now,
    }))
  ) {
    return failure('conflict', 'A Space with this slug exists already.', {
      field: 'slug',
    });
  }

  const written = await insertOperation(
    request,
    {
      id: (deps.newId ?? newOperationId)(),
      clientId,
      personId,
      type: 'space.create',
      input: parsed.input,
      idempotencyKey: key,
      requestHash,
      expiresAt: new Date(now.getTime() + PENDING_TTL_MS),
    },
    {
      maxOpen: MAX_OPEN_OPERATIONS,
      perWindow: OPERATION_PREPARE_HOUR,
      now,
    },
  );
  if (written.kind === 'rate_limited') {
    return failure('rate_limited', 'Too many operations prepared.', {
      retryAfterSeconds: written.retryAfterSeconds,
    });
  }
  if (written.kind === 'limit') {
    return failure(
      'limit_reached',
      `At most ${MAX_OPEN_OPERATIONS} operations can wait for approval at once.`,
      { field: 'open_operations' },
    );
  }
  if (written.kind === 'replay') return replayOrConflict(written.row);
  return { ok: true, data: { row: written.row, replay: false } };
}
