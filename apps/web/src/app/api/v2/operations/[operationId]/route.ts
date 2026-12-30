import {
  SPACES_CREATE_SCOPE,
  buildOperationV2,
} from '@hypha-platform/core/server';
import { apiV2Route } from '../../../../../lib/api-v2/wiring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * One operation of this app for this person (core feature "get an operation", #3010): its status
 * (`pending`, `signing`, `submitted`, `confirmed`, `rejected`, `failed`, `expired`, `unknown`) and,
 * once confirmed, the Space it created. Scope `spaces:create`. It answers what is saved and changes
 * nothing: while a submitted operation waits for the chain, `actions` holds `check`, the request that
 * compares it with the chain (`POST operations/{operationId}/check`).
 */
export const GET = apiV2Route<{ operationId: string }>(
  async ({ caller, channel, approvalBase }, { operationId }) =>
    buildOperationV2(
      { operationId },
      caller,
      { id: channel.id, slug: channel.slug },
      { approvalBase },
    ),
  { scope: SPACES_CREATE_SCOPE },
);
