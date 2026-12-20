import 'server-only';

import {
  findSharedSpaceSource,
  prepareSharedSource,
} from '../control-plane/shared-source';
import { createSharedReadCtx } from '../data-access/shared-context';
import { findSpaceHostFieldsBySlug } from '../data-access/spaces';
import type { ReadCtx, SharedReadCtx } from '../data-access/types';
import { failure, type Failure } from './failure';
import { isPubliclyOpen } from './space-read-gate';

/** The scope every shared read needs, in the token and in the share's ceiling. */
const READ_SCOPE = 'spaces:read';

export type SharedSpace = {
  /** What the features read the Space with. */
  ctx: SharedReadCtx;
  /** The channel the Space comes from, as a response names it. */
  channel: { slug: string; name: string };
};

/**
 * The one place that opens another channel's source for a request (#2785). `null` = the slug is not
 * a Space shared with the caller's channel, whatever the reason: the caller answers as for an
 * unknown slug.
 *
 * - The caller's own channel comes first: a slug it has is never looked for elsewhere.
 * - The share is read now, on every request (`findSharedSpaceSource`).
 * - The row in the sharer's database must be the on-chain Space the index recorded for the slug.
 *
 * Each feature still asks the policy, which decides a shared Space as for a visitor. A source that is active but cannot be read is `access_check_failed`, like a level that
 * cannot be read.
 */
export async function openSharedSpace(
  slug: string,
  ctx: ReadCtx,
): Promise<SharedSpace | Failure | null> {
  const caller = ctx.actor;
  if (caller.kind !== 'user' || !caller.via?.scopes.includes(READ_SCOPE))
    return null;
  try {
    if (await findSpaceHostFieldsBySlug(ctx, { slug })) return null;
    const found = await findSharedSpaceSource({
      slug,
      receiverChannelId: ctx.channelId,
    });
    if (!found || found.web3SpaceId === null) return null;
    if (!found.ceiling.includes(READ_SCOPE)) return null;

    // Asked of the chain before the source is opened: while the source cannot be read, a Space that
    // is not open must still answer like an unknown one.
    const open = await isPubliclyOpen(found.web3SpaceId);
    if (open !== true) return open === false ? null : open;

    await prepareSharedSource(found.source);
    const shared = createSharedReadCtx({
      channelId: found.channel.id,
      actor: { kind: 'visitor', address: caller.address },
    });
    const host = await findSpaceHostFieldsBySlug(shared, { slug });
    if (!host || host.web3SpaceId !== found.web3SpaceId) return null;
    return {
      ctx: shared,
      channel: { slug: found.channel.slug, name: found.channel.name },
    };
  } catch (error) {
    // Codes only: a driver's message can carry the statement or the host.
    const e = error as { name?: string; code?: string };
    console.error('[access] shared source could not be read', {
      channelId: ctx.channelId,
      name: e?.name,
      code: e?.code,
    });
    return failure(
      'access_check_failed',
      'The space could not be read right now.',
    );
  }
}
