import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import { selectOperation } from '../../data-access/operations';
import { failure, type Failure } from '../../access/failure';
import type { OperationRow } from '../../app-operations/status';

/** Operation ids are `op_` and 26 base32 characters; anything else is not looked up. */
const OPERATION_ID = /^op_[0-9a-hjkmnp-tv-z]{26}$/;

/**
 * Feature function "get an operation" (#3010): one operation of this app for this person, as
 * stored. Another app's or another person's operation, and an unknown id, read the same: not found.
 */
export async function getOperation(
  input: { id: string },
  ctx: ReadCtx,
): Promise<{ ok: true; data: OperationRow } | Failure> {
  const caller = ctx.actor;
  if (caller.kind !== 'user' || !caller.via) {
    return failure('unauthenticated', 'A verified user is required.');
  }
  const clientId = caller.via.clientId?.trim();
  if (!clientId) return failure('not_found', 'No such operation.');
  if (!OPERATION_ID.test(input.id)) {
    return failure('not_found', 'No such operation.');
  }
  const row = await selectOperation(
    { actor: caller, channelId: ctx.channelId },
    { id: input.id, clientId, personId: caller.person.id },
  );
  if (!row) return failure('not_found', 'No such operation.');
  return { ok: true, data: row };
}
