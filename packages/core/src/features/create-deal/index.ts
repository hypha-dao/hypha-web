import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import { createDeal as insertDeal } from '../../data-access/pipeline';
import { readPipelineConfig } from '../../data-access/pipeline';
import { failure, type Failure } from '../../access/failure';
import type { WriteAccessDeps } from '../../access/write-access';
import {
  pipelineCreateRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';
import {
  dealWriteFields,
  FIELD_RULES,
  firstFieldError,
} from '../pipeline-fields';
import { mapDealWriteFields } from '../pipeline-write';
import {
  peopleForDeals,
  presentDeal,
  type PresentedDeal,
} from '../pipeline-present';
import { requirePipelineSpace } from '../pipeline-access';
import { PIPELINE_WRITE_SCOPE } from './scope';

export { PIPELINE_WRITE_SCOPE };

const createSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    title: dealWriteFields.title,
    track: dealWriteFields.track,
    stage: dealWriteFields.stage,
    status: dealWriteFields.status,
    priority: dealWriteFields.priority,
    value: dealWriteFields.value,
    currency: dealWriteFields.currency,
    country: dealWriteFields.country,
    region: dealWriteFields.region,
    contacts: dealWriteFields.contacts,
    contactPerson: dealWriteFields.contactPerson,
    contactEmail: dealWriteFields.contactEmail,
    linkedinUrl: dealWriteFields.linkedinUrl,
    contactUrl: dealWriteFields.contactUrl,
    teamMembers: dealWriteFields.teamMembers,
    accountManager: dealWriteFields.accountManager,
    successRate: dealWriteFields.successRate,
    nextAction: dealWriteFields.nextAction,
    nextActionDate: dealWriteFields.nextActionDate,
    notes: dealWriteFields.notes,
    tags: dealWriteFields.tags,
    blocked: dealWriteFields.blocked,
    blockerReason: dealWriteFields.blockerReason,
    submissionDeadline: dealWriteFields.submissionDeadline,
    fundingRateSme: dealWriteFields.fundingRateSme,
    maxProjectSize: dealWriteFields.maxProjectSize,
    expectedPartners: dealWriteFields.expectedPartners,
    isConsortiumLead: dealWriteFields.isConsortiumLead,
    eligibleCountries: dealWriteFields.eligibleCountries,
    callReference: dealWriteFields.callReference,
    programme: dealWriteFields.programme,
    eligibilityNotes: dealWriteFields.eligibilityNotes,
  })
  .strict();

export type CreateDealInput = z.input<typeof createSchema>;

export type CreatedDeal = PresentedDeal;

export type CreateDealDeps = {
  rateLimiter: WriteRateLimiter;
  readMembership?: WriteAccessDeps['readMembership'];
};

/**
 * Feature function "create a Pipeline opportunity" for a person acting through an AI client.
 * The same membership rule as the Pipeline API, plus `pipeline:write`. The caller becomes the
 * owner. Track and stage slugs must exist on the space's Pipeline config.
 */
export async function createDeal(
  input: CreateDealInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: CreateDealDeps,
): Promise<{ ok: true; data: CreatedDeal } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;

  const parsed = createSchema.safeParse(input);
  if (!parsed.success) {
    const field = firstFieldError(parsed.error);
    return failure('invalid_input', FIELD_RULES[field] ?? 'Invalid input.', {
      field,
    });
  }
  const data = parsed.data;
  const loaded = await requirePipelineSpace(ctx, data.spaceSlug, {
    write: true,
    readMembership,
  });
  if (!loaded.ok) return loaded;
  const { space } = loaded;

  const config = await readPipelineConfig(ctx, { spaceId: space.id });
  const mapped = await mapDealWriteFields(ctx, space, data, null, config);
  if (!mapped.ok) return mapped;

  const slot = await rateLimiter.take(
    pipelineCreateRateKey(ctx.channelId, who.personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many Pipeline writes.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const created = await insertDeal(ctx, {
    spaceId: space.id,
    ownerId: who.personId,
    title: data.title,
    pipelineSwimlane: data.track,
    pipelineStatus: data.stage,
    ...mapped.patch,
  });
  const people = await peopleForDeals(ctx, [created]);
  return {
    ok: true,
    data: presentDeal(created, space.slug, config, people),
  };
}
