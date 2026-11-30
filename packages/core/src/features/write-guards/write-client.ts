import type { WriteCtx } from '../../data-access/types';
import { failure, type Failure } from '../../access/failure';

/**
 * The first check of every write an AI client makes (#2744, #2775): a verified person through the
 * authorization server, a token that names its client, and an origin the edge built for that same
 * client. A write is always attributed to a client; a token without one is refused.
 */
export function requireWriteClient(ctx: WriteCtx):
  | {
      ok: true;
      personId: number;
      clientId: string;
      address: `0x${string}` | null;
    }
  | Failure {
  const caller = ctx.actor;
  if (caller.kind !== 'user' || !caller.via) {
    return failure('unauthenticated', 'A verified user is required.');
  }
  const clientId = caller.via.clientId?.trim();
  if (!clientId) {
    return failure('forbidden', 'This app was not allowed to write.');
  }
  if (ctx.origin.kind !== 'mcp_client' || ctx.origin.clientId !== clientId) {
    return failure('forbidden', 'This app was not allowed to write.');
  }
  return {
    ok: true,
    personId: caller.person.id,
    clientId,
    address: caller.address,
  };
}
