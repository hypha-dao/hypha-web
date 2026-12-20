import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import { deleteDealById } from '../../data-access/pipeline';
import { failure, type Failure } from '../../access/failure';
import type { WriteAccessDeps } from '../../access/write-access';
import {
  pipelineEditRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';
import { FIELD_RULES, firstFieldError } from '../pipeline-fields';
import { requirePipelineSpace } from '../pipeline-access';

const deleteSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    dealId: z.number().int().positive(),
  })
  .strict();

export type DeleteDealInput = z.input<typeof deleteSchema>;

export type DeletedDeal = {
  spaceId: number;
  dealId: number;
  spaceSlug: string;
};

export type DeleteDealDeps = {
  rateLimiter: WriteRateLimiter;
  readMembership?: WriteAccessDeps['readMembership'];
};

/**
 * Feature function "delete a Pipeline opportunity". Same membership and `pipeline:write` as
 * create. The HTTP API deletes the row; there is no archive.
 */
export async function deleteDeal(
  input: DeleteDealInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: DeleteDealDeps,
): Promise<{ ok: true; data: DeletedDeal } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;

  const parsed = deleteSchema.safeParse(input);
  if (!parsed.success) {
    const field = firstFieldError(parsed.error);
    return failure('invalid_input', FIELD_RULES[field] ?? 'Invalid input.', {
      field,
    });
  }
  const { spaceSlug, dealId } = parsed.data;
  const loaded = await requirePipelineSpace(ctx, spaceSlug, {
    write: true,
    readMembership,
  });
  if (!loaded.ok) return loaded;
  const { space } = loaded;

  const slot = await rateLimiter.take(
    pipelineEditRateKey(ctx.channelId, who.personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many Pipeline writes.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  try {
    await deleteDealById(ctx, { id: dealId, spaceId: space.id });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('not found')) {
      return failure('not_found', 'Deal not found');
    }
    throw error;
  }

  return {
    ok: true,
    data: { spaceId: space.id, dealId, spaceSlug: space.slug },
  };
}
