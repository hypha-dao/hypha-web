import {
  SPACES_CREATE_SCOPE,
  buildOperationV2,
} from '@hypha-platform/core/server';
import {
  apiV2Route,
  operationConfirmDeps,
} from '../../../../../lib/api-v2/wiring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * One operation of this app for this person (core feature "get an operation", #3010): its status
 * (`pending`, `signing`, `submitted`, `confirmed`, `rejected`, `failed`, `expired`, `unknown`) and,
 * once confirmed, the Space it created. Scope `spaces:create`. A submitted operation is first
 * finished from the chain when it can be (the page may have closed before reporting it).
 */
export const GET = apiV2Route<{ operationId: string }>(
  async ({ caller, channel, approvalBase }, { operationId }) =>
    buildOperationV2(
      { operationId },
      caller,
      { id: channel.id, slug: channel.slug },
      { approvalBase, confirm: operationConfirmDeps },
    ),
  { scope: SPACES_CREATE_SCOPE },
);
