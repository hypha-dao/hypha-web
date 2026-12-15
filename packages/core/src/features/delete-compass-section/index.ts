import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { discardSpaceContextSectionSuggestion } from '../../data-access/space-context';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import {
  compassEditRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';
import { compassWriteFailure } from '../compass-write';
import { COMPASS_WRITE_SCOPE } from '../create-compass-section/scope';
import { spaceContextSectionKeySchema } from '../../space-context/validation';

const deleteSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    sectionKey: spaceContextSectionKeySchema,
  })
  .strict();

export type DeleteCompassSectionInput = z.input<typeof deleteSchema>;

export type DeletedCompassSection = {
  spaceId: number;
  spaceSlug: string;
  sectionKey: string;
  deleted: true;
};

export type DeleteCompassSectionDeps = {
  rateLimiter: WriteRateLimiter;
  readMembership?: WriteAccessDeps['readMembership'];
};

/**
 * Feature function "withdraw a Compass suggestion" for a person acting through an AI client:
 * discard a suggested addition. A new section that was never ratified is deleted; a suggested
 * restore leaves the section removed. Official sections are not deleted here (suggest removal
 * with `hypha_update_compass_section` `pendingChange: "remove"`). Same membership rule as the
 * Compass UI. A section on voting cannot be discarded.
 */
export async function deleteCompassSection(
  input: DeleteCompassSectionInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: DeleteCompassSectionDeps,
): Promise<{ ok: true; data: DeletedCompassSection } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;

  const parsed = deleteSchema.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return failure(
      'invalid_input',
      field === 'sectionKey' ? 'Unknown section.' : 'Invalid input.',
      { field },
    );
  }
  const { spaceSlug, sectionKey } = parsed.data;

  const space = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
  if (!space) return failure('not_found', 'Space not found');

  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: COMPASS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) return allowed;

  const slot = await rateLimiter.take(
    compassEditRateKey(ctx.channelId, who.personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many Compass writes.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const result = await discardSpaceContextSectionSuggestion(ctx, {
    spaceSlug,
    sectionKey,
  });
  if (!result.ok) return compassWriteFailure(result.error);

  return {
    ok: true,
    data: {
      spaceId: space.id,
      spaceSlug: space.slug,
      sectionKey,
      deleted: true,
    },
  };
}
