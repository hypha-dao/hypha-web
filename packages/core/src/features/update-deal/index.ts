import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import {
  findDealById,
  readPipelineConfig,
  updateDealById,
} from '../../data-access/pipeline';
import { failure, type Failure } from '../../access/failure';
import type { WriteAccessDeps } from '../../access/write-access';
import {
  pipelineEditRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';
import {
  dealWriteFields,
  FIELD_RULES,
  firstFieldError,
} from '../pipeline-fields';
import { changedWriteFields, mapDealWriteFields } from '../pipeline-write';
import {
  peopleForDeals,
  presentDeal,
  type PresentedDeal,
} from '../pipeline-present';
import { requirePipelineSpace } from '../pipeline-access';

const updateSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    dealId: z.number().int().positive(),
    title: dealWriteFields.title.optional(),
    track: dealWriteFields.track.optional(),
    stage: dealWriteFields.stage.optional(),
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
    owner: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export type UpdateDealInput = z.input<typeof updateSchema>;

export type UpdatedDeal = PresentedDeal & { fields: string[] };

export type UpdateDealDeps = {
  rateLimiter: WriteRateLimiter;
  readMembership?: WriteAccessDeps['readMembership'];
};

/**
 * Feature function "update a Pipeline opportunity", including moving it between tracks and
 * stages. Only the given fields change. Same membership and `pipeline:write` as create.
 */
export async function updateDeal(
  input: UpdateDealInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: UpdateDealDeps,
): Promise<{ ok: true; data: UpdatedDeal } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;

  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) {
    const field = firstFieldError(parsed.error);
    return failure('invalid_input', FIELD_RULES[field] ?? 'Invalid input.', {
      field,
    });
  }
  const { spaceSlug, dealId, ...fields } = parsed.data;
  const changed = changedWriteFields(fields);
  if (changed.length === 0) {
    return failure('invalid_input', FIELD_RULES.empty, { field: 'empty' });
  }

  const loaded = await requirePipelineSpace(ctx, spaceSlug, {
    write: true,
    readMembership,
  });
  if (!loaded.ok) return loaded;
  const { space } = loaded;

  const existing = await findDealById(ctx, { id: dealId, spaceId: space.id });
  if (!existing) return failure('not_found', 'Deal not found');

  const config = await readPipelineConfig(ctx, { spaceId: space.id });
  const mapped = await mapDealWriteFields(ctx, space, fields, existing, config);
  if (!mapped.ok) return mapped;

  const slot = await rateLimiter.take(
    pipelineEditRateKey(ctx.channelId, who.personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many Pipeline writes.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  try {
    const updated = await updateDealById(ctx, {
      id: dealId,
      spaceId: space.id,
      ...mapped.patch,
    });
    const people = await peopleForDeals(ctx, [updated]);
    return {
      ok: true,
      data: {
        ...presentDeal(updated, space.slug, config, people),
        fields: changed,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('not found')) {
      return failure('not_found', 'Deal not found');
    }
    throw error;
  }
}
