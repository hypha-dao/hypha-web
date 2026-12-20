import 'server-only';

import type { ReadCtx } from '../data-access/types';
import { findSpaceHostFieldsBySlug } from '../data-access/spaces';
import { readMemberAndDelegate } from '../access/chain-reads';
import { failure, type Failure } from '../access/failure';
import { decideSpaceAccess } from '../access/policy';
import { decideSpaceWrite, type WriteAccessDeps } from '../access/write-access';
import { PIPELINE_WRITE_SCOPE } from './create-deal/scope';

export type PipelineSpace = {
  id: number;
  slug: string;
  title: string | null;
  parentId: number | null;
  web3SpaceId: number | null;
  chatRoomId: string | null;
  pipelineEnabled: boolean;
};

export type PipelineAccessDeps = {
  readMembership?: WriteAccessDeps['readMembership'];
};

/**
 * Space for a Pipeline tool: it exists, Pipeline is on, the caller may see it, and they are a
 * member or a delegate. Writes also need `pipeline:write`. A space the caller may not see, or
 * one with Pipeline off, is `not_found`. A visible space they do not belong to is `forbidden`.
 */
export async function requirePipelineSpace(
  ctx: ReadCtx,
  spaceSlug: string,
  {
    write = false,
    readMembership,
  }: PipelineAccessDeps & { write?: boolean } = {},
): Promise<{ ok: true; space: PipelineSpace } | Failure> {
  const space = (await findSpaceHostFieldsBySlug(ctx, {
    slug: spaceSlug,
  })) as PipelineSpace | null;
  if (!space) return failure('not_found', 'Space not found');
  if (!space.pipelineEnabled) {
    return failure('not_found', 'Space not found');
  }

  if (write) {
    const allowed = await decideSpaceWrite(
      space,
      ctx,
      { scope: PIPELINE_WRITE_SCOPE },
      { readMembership },
    );
    if (!allowed.ok) return allowed;
    return { ok: true, space };
  }

  const decision = await decideSpaceAccess(space, ctx);
  if (decision.outcome === 'none') {
    return decision.failure.code === 'access_check_failed'
      ? decision.failure
      : failure('not_found', 'Space not found');
  }

  if (typeof space.web3SpaceId !== 'number') {
    return failure('not_found', 'Space not found');
  }
  if (ctx.actor.kind !== 'user' || !ctx.actor.address) {
    return failure('invalid_identity', 'Could not verify your identity.');
  }

  const membershipOf = readMembership ?? readMemberAndDelegate;
  let membership: { isMember: boolean; isDelegate: boolean };
  try {
    membership = await membershipOf(space.web3SpaceId, ctx.actor.address);
  } catch (error) {
    console.error('[access] pipeline membership chain read failed', {
      spaceId: space.id,
      error: error instanceof Error ? error.name : 'unknown',
    });
    return failure(
      'access_check_failed',
      'Membership could not be read from the chain.',
    );
  }
  if (!membership.isMember && !membership.isDelegate) {
    return failure(
      'forbidden',
      'Only members and delegates of this space can do this.',
    );
  }
  return { ok: true, space };
}
