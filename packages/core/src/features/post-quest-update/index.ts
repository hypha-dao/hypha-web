import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import { readQuestsListing, storeQuestUpdate } from '../../data-access/quests';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import {
  questUpdateRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';
import { QUESTS_WRITE_SCOPE } from '../create-quest-draft/scope';

/**
 * An update post: the app's own limits (text, links), with one difference: links must be plain
 * web links (`http` or `https`), since the person reads them in Hypha and in their AI app.
 */
const postQuestUpdateSchema = z.object({
  spaceSlug: z.string().trim().min(1).max(120),
  questSlug: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(2000),
  milestone: z.number().int().positive().optional(),
  links: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(120),
        url: z
          .string()
          .trim()
          .min(1)
          .max(1000)
          .refine((value) => {
            try {
              const url = new URL(value);
              return url.protocol === 'https:' || url.protocol === 'http:';
            } catch {
              return false;
            }
          }),
      }),
    )
    .max(8)
    .optional(),
});

export type PostQuestUpdateInput = z.input<typeof postQuestUpdateSchema>;

export type PostedQuestUpdate = {
  /** For the audit line only; not shown to a client. */
  spaceId: number;
  /** For the audit line only; not shown to a client. */
  questId: number;
  spaceSlug: string;
  questSlug: string;
  milestone: number | null;
};

export type PostQuestUpdateDeps = {
  rateLimiter: WriteRateLimiter;
  /** Test seam for the membership chain read. */
  readMembership?: WriteAccessDeps['readMembership'];
};

/** Which rule refused the input, without echoing the input itself. */
const FIELD_RULES: Record<string, string> = {
  spaceSlug: 'The space slug is required.',
  questSlug: 'The quest slug is required.',
  text: 'The update text must be 1 to 2000 characters.',
  milestone: 'The milestone must be the number of one of the quest milestones.',
  links:
    'At most 8 links, each with a label of 1 to 120 characters and an http or https address.',
};

/** The name the app shows on an update: the person's full name, else their nickname. */
function displayName(person: {
  name?: string;
  surname?: string;
  nickname?: string;
}): string | null {
  const full = [person.name, person.surname]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  return full || person.nickname?.trim() || null;
}

/**
 * Feature function "post a quest update" for a person acting through an AI client (#2610
 * batch 4b). In order: validate, find the space, apply the write rule (scope, grant, visibility,
 * on-chain member or delegate), find the quest in that space, check that it is open for updates
 * (active or paused) and that the person is its lead or one of its members, check the milestone,
 * take one write from the person's budget, then post through the app's own function, which checks
 * status and membership again. The post cannot be edited or removed. Nobody is notified.
 */
export async function postQuestUpdate(
  input: PostQuestUpdateInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: PostQuestUpdateDeps,
): Promise<{ ok: true; data: PostedQuestUpdate } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const { personId } = who;
  if (ctx.actor.kind !== 'user') {
    return failure('unauthenticated', 'A verified user is required.');
  }
  const person = ctx.actor.person;

  const parsed = postQuestUpdateSchema.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return failure('invalid_input', FIELD_RULES[field] ?? 'Invalid input.', {
      ...(field === 'milestone' ? { field } : {}),
    });
  }
  const { spaceSlug, questSlug, text, milestone, links } = parsed.data;

  const space = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
  if (!space) return failure('not_found', 'Space not found');

  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: QUESTS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) return allowed;

  // The read is scoped to the checked space; the slug check is a second guard.
  const listing = await readQuestsListing(ctx, {
    spaceId: space.id,
    slug: questSlug,
    includeArchived: true,
    offset: 0,
    limit: 1,
  });
  const quest = listing.items[0];
  if (!quest || quest.slug !== questSlug) {
    return failure('not_found', 'Quest not found');
  }
  if (quest.status === 'archived') {
    return failure('archived', 'The quest is archived.');
  }
  if (quest.status !== 'active' && quest.status !== 'paused') {
    return failure('not_active', 'The quest is not active.');
  }
  const onQuest =
    (quest.leadPersonId !== null && quest.leadPersonId === personId) ||
    quest.members.some((m) => m.personId !== null && m.personId === personId);
  if (!onQuest) {
    return failure(
      'forbidden',
      'Only the quest lead and quest members can post updates.',
      { field: 'quest' },
    );
  }
  if (
    milestone !== undefined &&
    !quest.milestones.some((m) => m.order === milestone)
  ) {
    return failure('invalid_input', FIELD_RULES.milestone, {
      field: 'milestone',
    });
  }

  // After every check, so a refused call spends nothing.
  const slot = await rateLimiter.take(
    questUpdateRateKey(ctx.channelId, personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many quest updates posted.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const posted = await storeQuestUpdate(ctx, {
    spaceSlug: space.slug,
    questSlug,
    input: {
      text,
      milestoneOrder: milestone ?? null,
      // The app labels an update about a milestone `M<number>` when no label is given.
      milestoneLabel: null,
      links: (links ?? []).map((link) => ({
        label: link.label,
        url: link.url,
      })),
    },
    actor: {
      id: personId,
      name: displayName(person),
      avatarUrl: person.avatarUrl ?? null,
    },
  });
  if (!posted.ok) {
    // The quest changed between the check and the post.
    switch (posted.error) {
      case 'archived':
        return failure('archived', 'The quest is archived.');
      case 'not_active':
        return failure('not_active', 'The quest is not active.');
      case 'forbidden':
        return failure(
          'forbidden',
          'Only the quest lead and quest members can post updates.',
          { field: 'quest' },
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
      questSlug,
      milestone: milestone ?? null,
    },
  };
}
