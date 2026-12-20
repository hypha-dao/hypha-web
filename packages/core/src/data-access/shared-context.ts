import type { SharedReadCtx } from './types';

/**
 * The contexts made for a shared source (#2785). `connectionFor` accepts no other, so an object
 * that only looks like one opens nothing. `access/shared-sources.ts` is the one caller, after it
 * checked the share on this request (a test keeps it so).
 */
const opened = new WeakSet<object>();

export function createSharedReadCtx(
  ctx: Pick<SharedReadCtx, 'actor' | 'channelId'>,
): SharedReadCtx {
  const shared = Object.freeze({
    channelId: ctx.channelId,
    actor: Object.freeze({ kind: 'visitor', address: ctx.actor.address }),
  }) as SharedReadCtx;
  opened.add(shared);
  return shared;
}

export function isOpenedSharedReadCtx(ctx: object): ctx is SharedReadCtx {
  return opened.has(ctx);
}

/**
 * What to log when a read fails. For a shared source only the error's name and code: a driver's
 * message can carry the statement or the host of the sharing channel's database.
 */
export function loggableError(ctx: object, error: unknown): unknown {
  if (!isOpenedSharedReadCtx(ctx)) return error;
  const e = error as {
    name?: string;
    code?: string;
    cause?: { code?: string };
  } | null;
  return { name: e?.name, code: e?.code ?? e?.cause?.code };
}
