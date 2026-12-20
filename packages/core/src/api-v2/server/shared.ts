import 'server-only';

import type { Failure } from '../../access/failure';
import { openSharedSpace, type SharedSpace } from '../../access/shared-sources';
import type { ReadCtx, SharedReadCtx } from '../../data-access/types';

type Result<T> = { ok: true; data: T } | Failure;

/**
 * One read about one space, in the app's own channel first and then, when the slug is not a space
 * there, in a channel that shares it (#2785). When it is not shared either, the answer is the first
 * one, so it is the same body as for an unknown slug. Only the API's builders use this: the same
 * features serve the MCP, which shows no shared spaces.
 */
export async function readOwnOrShared<Own, Shared>(
  slug: string,
  ctx: ReadCtx,
  read: {
    own: (ctx: ReadCtx) => Promise<Result<Own>>;
    shared: (
      ctx: SharedReadCtx,
      channel: SharedSpace['channel'],
    ) => Promise<Result<Shared>>;
  },
): Promise<Result<Own | Shared>> {
  const own = await read.own(ctx);
  if (own.ok || own.code !== 'not_found') return own;
  const shared = await openSharedSpace(slug, ctx);
  if (!shared) return own;
  if ('ok' in shared) return shared;
  return read.shared(shared.ctx, shared.channel);
}
