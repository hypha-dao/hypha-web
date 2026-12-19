import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import { createQuestDraftUnlessDuplicate } from '../../data-access/quests';
import { readSignalWorkflowConfig } from '../../data-access/signals';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import { QUEST_GOAL_LIMIT } from '../../space-quests/constants';
import { schemaQuestCreateDraftPayload } from '../../space-quests/validation';
import {
  DUPLICATE_WINDOW_MS,
  normaliseForDuplicate,
  questDraftRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';

import {
  BOARD_SLUG,
  DRAFT_FIELD_RULES,
  buildQuestDraftPayload,
  deliverableInput,
  draftFieldError,
  draftMemberInput,
  draftMilestoneInput,
  firstDraftIssueField,
  isoDate,
  peopleWithoutHandles,
  resolveDraftPeople,
  rewardInput,
  scopeList,
} from './payload';
import { QUESTS_WRITE_SCOPE } from './scope';

export { QUESTS_WRITE_SCOPE };
export {
  BOARD_SLUG,
  DRAFT_FIELD_RULES,
  applyQuestDraftPatch,
  buildQuestDraftPayload,
  deliverableInput,
  draftFieldError,
  draftMemberInput,
  draftMilestoneInput,
  firstDraftIssueField,
  firstOpenStep,
  isCalendarDate,
  isoDate,
  peopleFromStoredDraft,
  peopleWithoutHandles,
  resolveDraftPeople,
  rewardInput,
  scopeList,
} from './payload';
export type { BuiltDraftPeople } from './payload';

/** At most this many drafts per person and space through this path (the app sets no cap). */
export const QUEST_DRAFTS_PER_SPACE_MAX = 25;

/**
 * What an AI client may put in a draft: the app's own field limits, with the title and the goal
 * required (the two the app needs before a draft can be submitted). People are named by the
 * `handle` that `hypha_list_members` gives, never by person id.
 */
const createQuestDraftSchema = z.object({
  spaceSlug: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(200),
  goal: z.string().trim().min(1).max(QUEST_GOAL_LIMIT),
  scopeIn: scopeList.optional(),
  scopeOut: scopeList.optional(),
  successCriteria: z.string().trim().max(20_000).optional(),
  milestones: z.array(draftMilestoneInput).max(30).optional(),
  rewards: z.array(rewardInput).max(12).optional(),
  targetDate: isoDate.optional(),
  board: z.string().trim().min(1).max(64).regex(BOARD_SLUG).optional(),
  lead: z.string().trim().min(1).max(120).optional(),
  members: z.array(draftMemberInput).max(50).optional(),
  deliverables: z.array(deliverableInput).max(40).optional(),
});

export type CreateQuestDraftInput = z.input<typeof createQuestDraftSchema>;

export type CreatedQuestDraft = {
  /** The draft's id: the draft page is `/dho/<space>/quests/new?draft=<id>`. */
  id: number;
  /** For the audit line only; not shown to a client. */
  spaceId: number;
  spaceSlug: string;
  /** True when this is the draft an identical earlier call created (nothing new was written). */
  duplicate: boolean;
};

export type CreateQuestDraftDeps = {
  rateLimiter: WriteRateLimiter;
  /** Test seam for the membership chain read. */
  readMembership?: WriteAccessDeps['readMembership'];
};

/** The value with object keys sorted at every level (arrays keep their order). */
function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((k) => [k, sortedKeys((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

/**
 * What makes two drafts the same for the duplicate rule: every field of the draft, with the title
 * and the goal compared normalised. A call that changes anything (a milestone added, a reward
 * corrected, a person named) is a new draft, never the old one returned without the change. Keys
 * are compared sorted: the stored payload is `jsonb`, which does not keep the order they were
 * written in.
 */
export function sameDraftContent(
  draft: z.infer<typeof schemaQuestCreateDraftPayload>['draft'],
) {
  const key = (d: { name?: unknown; goal?: unknown }) =>
    JSON.stringify(
      sortedKeys({
        ...d,
        name: normaliseForDuplicate(String(d.name ?? '')),
        goal: normaliseForDuplicate(String(d.goal ?? '')),
      }),
    );
  const wanted = key(draft);
  return (row: { name: string; payload: unknown }) => {
    const stored = (row.payload as { draft?: unknown } | null)?.draft;
    if (!stored || typeof stored !== 'object') return false;
    return key(stored as { name?: unknown; goal?: unknown }) === wanted;
  };
}

/** The app's draft list keeps 160 characters of the title; cut by character, never mid-pair. */
export function draftListName(title: string): string {
  return Array.from(title).slice(0, 160).join('');
}

/**
 * Feature function "create a quest draft" for a person acting through an AI client. In order:
 * validate, find the space, apply the write rule (scope, grant, visibility, on-chain member or
 * delegate), check the board, resolve named people, take one write from the person's budget, then
 * store the draft unless an identical one was made in the duplicate window or the person already
 * holds the most drafts allowed in the space. A draft is not a submission: space members can open
 * it in Hypha, complete it together, and submit it. Nobody is notified.
 */
export async function createQuestDraft(
  input: CreateQuestDraftInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: CreateQuestDraftDeps,
): Promise<{ ok: true; data: CreatedQuestDraft } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const { personId } = who;

  const parsed = createQuestDraftSchema.safeParse(input);
  if (!parsed.success) {
    return draftFieldError(firstDraftIssueField(parsed.error));
  }
  const draft = parsed.data;

  const space = await findSpaceHostFieldsBySlug(ctx, { slug: draft.spaceSlug });
  if (!space) return failure('not_found', 'Space not found');

  const allowed = await decideSpaceWrite(
    space,
    ctx,
    { scope: QUESTS_WRITE_SCOPE },
    { readMembership },
  );
  if (!allowed.ok) return allowed;

  if (draft.board !== undefined) {
    const workflow = await readSignalWorkflowConfig(ctx, { spaceId: space.id });
    if (!workflow.boards.some((b) => b.slug === draft.board && !b.archived)) {
      return failure('invalid_input', DRAFT_FIELD_RULES.board, {
        field: 'board',
      });
    }
  }

  const web3SpaceId =
    typeof space.web3SpaceId === 'number' ? space.web3SpaceId : null;
  const needsPeople =
    Boolean(draft.lead) ||
    (draft.members?.length ?? 0) > 0 ||
    (draft.milestones ?? []).some(
      (item) =>
        Boolean(item.owner) ||
        (item.tasks ?? []).some((task) => Boolean(task.assignee)),
    );
  const people = needsPeople
    ? await resolveDraftPeople(ctx, web3SpaceId, {
        lead: draft.lead,
        members: draft.members,
        milestones: draft.milestones,
      })
    : { ok: true as const, people: peopleWithoutHandles(draft.milestones) };
  if (!people.ok) return people;

  // Built before the budget is taken: the input rules above keep every field inside the app's
  // own payload limits, and if one ever did not, the call is refused without spending anything.
  const built = buildQuestDraftPayload(draft, people.people);
  if (!built.ok) return failure('invalid_input', 'Invalid input.');
  const payload = built.payload;

  // After the access checks, so a refused call spends nothing; a duplicate still counts.
  const slot = await rateLimiter.take(
    questDraftRateKey(ctx.channelId, personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many quest drafts created.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const stored = await createQuestDraftUnlessDuplicate(
    ctx,
    {
      spaceId: space.id,
      authorPersonId: personId,
      name: draftListName(draft.title),
      payload: payload as Record<string, unknown>,
    },
    {
      windowSeconds: DUPLICATE_WINDOW_MS / 1000,
      sameContent: sameDraftContent(payload.draft),
      maxDrafts: QUEST_DRAFTS_PER_SPACE_MAX,
    },
  );
  if (stored.kind === 'limit') {
    return failure(
      'limit_reached',
      `At most ${QUEST_DRAFTS_PER_SPACE_MAX} quest drafts per space.`,
    );
  }
  return {
    ok: true,
    data: {
      id: stored.id,
      spaceId: space.id,
      spaceSlug: space.slug,
      duplicate: stored.kind === 'duplicate',
    },
  };
}
