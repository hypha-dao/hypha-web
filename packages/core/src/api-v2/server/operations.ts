import 'server-only';

import {
  prepareOperation,
  type PrepareOperationDeps,
} from '../../features/prepare-operation';
import { getOperation } from '../../features/get-operation';
import {
  checkOperation,
  type ConfirmDeps,
} from '../../features/confirm-operation';
import type { StoredOperation } from '../../app-operations/server/store';
import { viewOperation, type OperationView } from '../../app-operations/status';
import type { Failure } from '../../access/failure';
import { toV2Failure, type V2Caller, type V2Failure } from '../failure';
import { badInput, type V2BadRequest } from './request';

/** The channel the edge resolved: the operation lives in its database, its slug is in the link. */
export type V2OperationChannel = { id: string; slug: string };

export type OperationV2 = OperationView;

export type V2OperationFailure = V2Failure & { retryAfterSeconds?: number };

/** The feature's refusal, with the operation flow's own codes for its two conflicts. */
function operationFailure(f: Failure): V2OperationFailure {
  const base = toV2Failure(f);
  if (f.code === 'conflict' && f.field === 'idempotency_key')
    return {
      ...base,
      error: 'Idempotency key reused',
      code: 'idempotency_conflict',
    };
  if (f.code === 'conflict' && f.field === 'slug')
    return { ...base, error: 'Slug taken', code: 'slug_taken' };
  if (f.code === 'rate_limited' && f.retryAfterSeconds !== undefined)
    return { ...base, retryAfterSeconds: f.retryAfterSeconds };
  return base;
}

/**
 * API presentation of "prepare an operation" (route `POST operations`). Body
 * `{ type: 'space.create', input }`, header `Idempotency-Key`. 201 with the new operation and the
 * link where the person approves it; 200 with the same operation for a replay of the same key and
 * body.
 */
export async function buildPrepareOperationV2(
  request: { body: unknown; idempotencyKey: string | null },
  caller: V2Caller,
  channel: V2OperationChannel,
  deps: PrepareOperationDeps & { approvalBase: string },
): Promise<
  | { ok: true; status: 200 | 201; body: OperationV2 }
  | V2BadRequest
  | V2OperationFailure
> {
  const body = request.body;
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return badInput('The body must be a JSON object: { type, input }.');
  const extra = Object.keys(body).filter((k) => k !== 'type' && k !== 'input');
  if (extra.length) return badInput(`Unknown field: ${extra.join(', ')}.`);
  const { type, input } = body as { type?: unknown; input?: unknown };

  const r = await prepareOperation(
    { type, input, idempotencyKey: request.idempotencyKey },
    { actor: caller, channelId: channel.id },
    deps,
  );
  if (!r.ok) return operationFailure(r);
  const now = deps.now?.() ?? new Date();
  return {
    ok: true,
    status: r.data.replay ? 200 : 201,
    body: viewOperation(r.data.row, {
      now,
      approvalBase: deps.approvalBase,
      channelSlug: channel.slug,
    }),
  };
}

/**
 * API presentation of "get an operation" (route `GET operations/{operationId}`): the operation as it
 * is saved. Changes nothing. `checkedAt` says how old the comparison with the chain is, and `actions`
 * holds `check` while asking for a new one can change the answer.
 */
export async function buildOperationV2(
  query: { operationId: string },
  caller: V2Caller,
  channel: V2OperationChannel,
  deps: { approvalBase: string; now?: () => Date },
): Promise<{ ok: true; body: OperationV2 } | V2OperationFailure> {
  const r = await getOperation(
    { id: query.operationId },
    { actor: caller, channelId: channel.id },
  );
  if (!r.ok) return operationFailure(r);
  return {
    ok: true,
    body: viewOperation(r.data, {
      now: deps.now?.() ?? new Date(),
      approvalBase: deps.approvalBase,
      channelSlug: channel.slug,
    }),
  };
}

/**
 * API presentation of "check an operation" (route `POST operations/{operationId}/check`): a submitted
 * operation is compared with the chain, its outcome is saved, and the operation is answered as the
 * read shows it. Any other operation is answered as it is. Safe to repeat.
 */
export async function buildCheckOperationV2(
  query: { operationId: string },
  caller: V2Caller,
  channel: V2OperationChannel,
  deps: { approvalBase: string; confirm: ConfirmDeps },
): Promise<{ ok: true; body: OperationV2 } | V2OperationFailure> {
  const r = await getOperation(
    { id: query.operationId },
    { actor: caller, channelId: channel.id },
  );
  if (!r.ok) return operationFailure(r);
  const row =
    r.data.status === 'submitted' && caller.kind === 'user' && caller.person.sub
      ? await checkOperation(
          r.data as StoredOperation,
          { channelId: channel.id, sub: caller.person.sub },
          deps.confirm,
        )
      : r.data;
  return {
    ok: true,
    body: viewOperation(row, {
      now: deps.confirm.now?.() ?? new Date(),
      approvalBase: deps.approvalBase,
      channelSlug: channel.slug,
    }),
  };
}
