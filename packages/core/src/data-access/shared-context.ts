import { errorCodes } from '../common/error-codes';
import type { SharedReadCtx, SharedSourceCtx } from './types';

/**
 * The contexts made for a shared source (#2785). `connectionFor` accepts no other, so an object
 * that only looks like one opens nothing. `access/shared-sources.ts` is the one caller, after it
 * checked the share on this request (a test keeps it so).
 */
const opened = new WeakSet<object>();

export function createSharedReadCtx(
  ctx: Pick<SharedReadCtx, 'actor' | 'channelId' | 'web3SpaceId'>,
): SharedReadCtx {
  const shared = Object.freeze({
    channelId: ctx.channelId,
    web3SpaceId: ctx.web3SpaceId,
    actor: Object.freeze({ kind: 'visitor', address: ctx.actor.address }),
  }) as SharedReadCtx;
  opened.add(shared);
  return shared;
}

/** The context for listing the Spaces of a sharing channel; same caller, same rule. */
export function createSharedSourceCtx(
  ctx: Pick<SharedSourceCtx, 'actor' | 'channelId'>,
): SharedSourceCtx {
  const shared = Object.freeze({
    channelId: ctx.channelId,
    actor: Object.freeze({ kind: 'visitor', address: ctx.actor.address }),
  }) as SharedSourceCtx;
  opened.add(shared);
  return shared;
}

export function isOpenedSharedCtx(ctx: object): boolean {
  return opened.has(ctx);
}

/**
 * What to log when a read fails: for a shared source only the error's name and code, so nothing
 * about the sharing channel's database reaches the log.
 */
export function loggableError(ctx: object, error: unknown): unknown {
  return isOpenedSharedCtx(ctx) ? errorCodes(error) : error;
}
