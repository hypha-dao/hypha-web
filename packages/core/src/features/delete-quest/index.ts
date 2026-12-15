import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import {
  deleteSpaceQuestRecord,
  readQuestsListing,
} from '../../data-access/quests';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import { QUESTS_WRITE_SCOPE } from '../create-quest-draft/scope';
import {
  questEditRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';

const deleteQuestSchema = z.object({
  spaceSlug: z.string().trim().min(1).max(120),
  questSlug: z.string().trim().min(1).max(200),
});

export type DeleteQuestInput = z.input<typeof deleteQuestSchema>;

export type DeletedQuest = {
  spaceId: number;
  questId: number;
  spaceSlug: string;
  questSlug: string;
};

export type DeleteQuestDeps = {
  rateLimiter: WriteRateLimiter;
  readMembership?: WriteAccessDeps['readMembership'];
};

const FIELD_RULES: Record<string, string> = {
  spaceSlug: 'The space slug is required.',
  questSlug: 'The quest slug is required.',
};

function displayName(person: {
  name?: string | null;
  surname?: string | null;
  nickname?: string | null;
}): string | null {
  const full = [person.name, person.surname]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  return full || person.nickname?.trim() || null;
}

/**
 * Feature function "delete a quest" for a person acting through an AI client. In order:
 * validate, find the space, apply the write rule (scope, grant, visibility, on-chain member or
 * delegate), find the quest, take one write from the person's edit budget, then delete through
 * the app's own function (lead, or the creator of a still-proposed quest; refused when the
 * proposal has been accepted).
 */
export async function deleteQuest(
  input: DeleteQuestInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: DeleteQuestDeps,
): Promise<{ ok: true; data: DeletedQuest } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const { personId } = who;
  if (ctx.actor.kind !== 'user') {
    return failure('unauthenticated', 'A verified user is required.');
  }
  const person = ctx.actor.person;

  const parsed = deleteQuestSchema.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return failure('invalid_input', FIELD_RULES[field] ?? 'Invalid input.');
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

  const listing = await readQuestsListing(ctx, {
    spaceId: space.id,
    slug: data.questSlug,
    includeArchived: true,
    offset: 0,
    limit: 1,
  });
  const quest = listing.items[0];
  if (!quest || quest.slug !== data.questSlug) {
    return failure('not_found', 'Quest not found');
  }

  const slot = await rateLimiter.take(questEditRateKey(personId));
  if (!slot.ok) {
    return failure('rate_limited', 'Too many quest edits.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const deleted = await deleteSpaceQuestRecord(ctx, {
    spaceSlug: space.slug,
    questSlug: data.questSlug,
    actor: { id: personId, name: displayName(person) },
  });
  if (!deleted.ok) {
    switch (deleted.error) {
      case 'lead_only':
        return failure(
          'forbidden',
          'Only the quest lead can delete this quest.',
          { field: 'lead' },
        );
      case 'delete_blocked_ratified':
        return failure(
          'conflict',
          'A quest whose proposal has been accepted cannot be deleted.',
          { field: 'ratified' },
        );
      case 'forbidden':
        return failure(
          'forbidden',
          'Only the quest lead can delete this quest.',
          { field: 'lead' },
        );
      default:
        return failure('not_found', 'Quest not found');
    }
  }

  return {
    ok: true,
    data: {
      spaceId: space.id,
      questId: quest.id,
      spaceSlug: space.slug,
      questSlug: data.questSlug,
    },
  };
}
