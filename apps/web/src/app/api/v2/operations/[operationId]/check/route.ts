import {
  SPACES_CREATE_SCOPE,
  buildCheckOperationV2,
} from '@hypha-platform/core/server';
import {
  apiV2Route,
  operationConfirmDeps,
} from '../../../../../../lib/api-v2/wiring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Compare an operation of this app for this person with the chain, save the outcome, and answer the
 * operation as `GET operations/{operationId}` shows it (core feature "confirm an operation", #3010).
 * No body. Scope `spaces:create`. Safe to repeat: an operation that is not waiting for the chain is
 * answered as it is. An app calls it while the operation is `submitted`; without it, an operation
 * whose approval page was closed early is not finished.
 */
export const POST = apiV2Route.post<{ operationId: string }>(
  async ({ caller, channel, approvalBase }, { operationId }) =>
    buildCheckOperationV2(
      { operationId },
      caller,
      { id: channel.id, slug: channel.slug },
      { approvalBase, confirm: operationConfirmDeps },
    ),
  { scope: SPACES_CREATE_SCOPE, body: false },
);
