import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import { deleteSpaceQuestDraftRecord } from '../../data-access/quests';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import { QUESTS_WRITE_SCOPE } from '../create-quest-draft/scope';
import {
  questDraftRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';

const deleteSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    draftId: z.number().int().positive(),
  })
  .strict();

export type DeleteQuestDraftInput = z.input<typeof deleteSchema>;

export type DeletedQuestDraft = {
  spaceId: number;
  draftId: number;
  spaceSlug: string;
};

export type DeleteQuestDraftDeps = {
  rateLimiter: WriteRateLimiter;
  readMembership?: WriteAccessDeps['readMembership'];
};

/**
 * Feature function "delete a quest draft" for a person acting through an AI client. Only the
 * person who created the draft can delete it. An invited lead or member who can see it is
 * refused as forbidden, not as not found.
 */
export async function deleteQuestDraft(
  input: DeleteQuestDraftInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: DeleteQuestDraftDeps,
): Promise<{ ok: true; data: DeletedQuestDraft } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const { personId } = who;

  const parsed = deleteSchema.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return failure(
      'invalid_input',
      field === 'draftId'
        ? 'The draft id is required.'
        : 'The space slug is required.',
    );
  }
  const data = parsed.data;

  const space = await findSpaceHostFieldsBySlug(ctx, { slug: data.spaceSlug });
  if (!space) return failure('not_found', 'Space not found');

  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: QUESTS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) return allowed;

  const slot = await rateLimiter.take(
    questDraftRateKey(ctx.channelId, personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many quest drafts written.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const deleted = await deleteSpaceQuestDraftRecord(ctx, {
    spaceSlug: space.slug,
    draftId: data.draftId,
    actorPersonId: personId,
  });
  if (!deleted) return failure('not_found', 'Space not found');
  if (!deleted.ok) {
    if (deleted.error === 'forbidden') {
      return failure(
        'forbidden',
        'Only the person who created this draft can delete it.',
        { field: 'draft' },
      );
    }
    return failure('not_found', 'Draft not found');
  }

  return {
    ok: true,
    data: {
      spaceId: space.id,
      draftId: data.draftId,
      spaceSlug: space.slug,
    },
  };
}
