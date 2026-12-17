import {
  SPACES_CREATE_SCOPE,
  buildPrepareOperationV2,
} from '@hypha-platform/core/server';
import {
  apiV2Route,
  operationPrepareLimiter,
} from '../../../../lib/api-v2/wiring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Prepare an operation for the person (core feature "prepare an operation", #3010). Body
 * `{ "type": "space.create", "input": { ... } }`, header `Idempotency-Key` (required). Scope
 * `spaces:create`. Answers the operation with `approvalUrl`, the Hypha page where the person
 * approves and signs it; the app follows it with `GET operations/{operationId}`.
 */
export const POST = apiV2Route.post(
  async ({ request, caller, channel, approvalBase, body }) =>
    buildPrepareOperationV2(
      { body, idempotencyKey: request.headers.get('idempotency-key') },
      caller,
      { id: channel.id, slug: channel.slug },
      { rateLimiter: operationPrepareLimiter, approvalBase },
    ),
  { scope: SPACES_CREATE_SCOPE },
);
