import 'server-only';

import { z } from 'zod';

import type { ReadCtx } from '../../data-access/types';
import { findDealById, readPipelineConfig } from '../../data-access/pipeline';
import { failure, type Failure } from '../../access/failure';
import { firstFieldError } from '../pipeline-fields';
import {
  peopleForDeals,
  presentDeal,
  type PresentedDeal,
} from '../pipeline-present';
import {
  requirePipelineSpace,
  type PipelineAccessDeps,
} from '../pipeline-access';

const getSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    dealId: z.number().int().positive(),
  })
  .strict();

export type GetDealInput = z.input<typeof getSchema>;

export type DealDetail = PresentedDeal;

export type GetDealDeps = PipelineAccessDeps;

/**
 * Feature function "get one Pipeline opportunity": full fields the MCP tools may show.
 * Pipeline must be on; the caller must be a member or a delegate. No person ids or room ids.
 */
export async function getDeal(
  input: GetDealInput,
  ctx: ReadCtx,
  deps: GetDealDeps = {},
): Promise<{ ok: true; data: DealDetail } | Failure> {
  const parsed = getSchema.safeParse(input);
  if (!parsed.success) {
    const field = firstFieldError(parsed.error);
    return failure(
      'invalid_input',
      field === 'dealId'
        ? 'The deal id is required.'
        : 'The space slug is required.',
      { field },
    );
  }
  const { spaceSlug, dealId } = parsed.data;
  const loaded = await requirePipelineSpace(ctx, spaceSlug, deps);
  if (!loaded.ok) return loaded;
  const { space } = loaded;

  const deal = await findDealById(ctx, { id: dealId, spaceId: space.id });
  if (!deal) return failure('not_found', 'Deal not found');

  const config = await readPipelineConfig(ctx, { spaceId: space.id });
  const people = await peopleForDeals(ctx, [deal]);
  return {
    ok: true,
    data: presentDeal(deal, space.slug, config, people),
  };
}
