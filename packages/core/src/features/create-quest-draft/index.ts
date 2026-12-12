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
import {
  QUEST_GOAL_LIMIT,
  QUEST_SCOPE_ITEM_LIMIT,
  QUEST_SCOPE_TEXT_LIMIT,
  QUEST_STEWARD_STEPS,
  QUEST_SUCCESS_CRITERIA_LIMIT,
  type QuestStewardStep,
} from '../../space-quests/constants';
import { bulletsToMarkdownList } from '../../space-quests/markdown';
import { schemaQuestCreateDraftPayload } from '../../space-quests/validation';
import {
  DUPLICATE_WINDOW_MS,
  normaliseForDuplicate,
  questDraftRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';

import { QUESTS_WRITE_SCOPE } from './scope';

export { QUESTS_WRITE_SCOPE };

/** At most this many drafts per person and space through this path (the app sets no cap). */
export const QUEST_DRAFTS_PER_SPACE_MAX = 25;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A calendar date as YYYY-MM-DD that exists (no 30 February: `Date` would roll it over). */
export function isCalendarDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}
const isoDate = z.string().trim().refine(isCalendarDate);

/** The board slug rule of the app (`normalizeSlugBase`), which the draft's `domain` also holds. */
const BOARD_SLUG = /^[a-z0-9_]+$/;

/**
 * Scope items become one bullet list per side (`- item` lines), which the app caps at
 * QUEST_SCOPE_TEXT_LIMIT; the items must fit in it together, not only one by one.
 */
const scopeList = z
  .array(z.string().trim().min(1).max(QUEST_SCOPE_ITEM_LIMIT))
  .max(50)
  .refine(
    (items) => bulletsToMarkdownList(items).length <= QUEST_SCOPE_TEXT_LIMIT,
  );

/**
 * What an AI client may put in a draft: the app's own field limits, with the title and the goal
 * required (the two the app needs before a draft can be submitted). No people: the lead, the
 * members and milestone owners are chosen by the person in Hypha.
 */
const createQuestDraftSchema = z.object({
  spaceSlug: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(200),
  goal: z.string().trim().min(1).max(QUEST_GOAL_LIMIT),
  scopeIn: scopeList.optional(),
  scopeOut: scopeList.optional(),
  successCriteria: z
    .string()
    .trim()
    .max(QUEST_SUCCESS_CRITERIA_LIMIT)
    .optional(),
  milestones: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(160),
        description: z.string().trim().max(10_000).optional(),
        dueDate: isoDate.optional(),
      }),
    )
    .max(30)
    .optional(),
  rewards: z
    .array(
      z.object({
        amount: z
          .string()
          .trim()
          .max(40)
          .regex(/^\d+(\.\d+)?$/),
        token: z
          .string()
          .trim()
          .min(1)
          .max(40)
          .regex(/^[A-Za-z0-9._$-]+$/),
      }),
    )
    .max(12)
    .optional(),
  targetDate: isoDate.optional(),
  board: z.string().trim().min(1).max(64).regex(BOARD_SLUG).optional(),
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

/** Which rule refused the input, without echoing the input itself. */
const FIELD_RULES: Record<string, string> = {
  spaceSlug: 'The space slug is required.',
  title: 'The title must be 1 to 200 characters.',
  goal: `The goal must be 1 to ${QUEST_GOAL_LIMIT} characters.`,
  scopeIn: `At most 50 in-scope items, each 1 to ${QUEST_SCOPE_ITEM_LIMIT} characters and ${QUEST_SCOPE_TEXT_LIMIT} characters in all.`,
  scopeOut: `At most 50 out-of-scope items, each 1 to ${QUEST_SCOPE_ITEM_LIMIT} characters and ${QUEST_SCOPE_TEXT_LIMIT} characters in all.`,
  successCriteria: `The success criteria must be at most ${QUEST_SUCCESS_CRITERIA_LIMIT} characters.`,
  milestones:
    'At most 30 milestones, each with a name of 1 to 160 characters, a description of at most 10000 characters and a due date as YYYY-MM-DD.',
  rewards:
    'At most 12 rewards, each an amount as a plain number and a token symbol of 1 to 40 characters.',
  targetDate: 'The target date must be a date as YYYY-MM-DD.',
  board: 'The board must be a board slug of the space.',
};

type ParsedDraft = z.output<typeof createQuestDraftSchema>;

/**
 * The step the create form's guided helper opens on: the first section the draft leaves empty,
 * so it does not ask again for what is already filled. The members section is always empty here
 * (no people), so the helper never opens past it.
 */
export function firstOpenStep(draft: ParsedDraft): number {
  const filled: Partial<Record<QuestStewardStep, boolean>> = {
    goal: true,
    scope: (draft.scopeIn?.length ?? 0) + (draft.scopeOut?.length ?? 0) > 0,
    success: Boolean(draft.successCriteria),
    milestones: (draft.milestones?.length ?? 0) > 0,
  };
  const index = QUEST_STEWARD_STEPS.findIndex((step) => !filled[step]);
  return index === -1 ? 0 : index;
}

/** The payload the app's create form saves and reads back, built from the AI client's fields. */
export function buildQuestDraftPayload(
  draft: ParsedDraft,
):
  | { ok: true; payload: z.infer<typeof schemaQuestCreateDraftPayload> }
  | { ok: false } {
  const scopeIn = draft.scopeIn ?? [];
  const scopeOut = draft.scopeOut ?? [];
  const parsed = schemaQuestCreateDraftPayload.safeParse({
    draft: {
      name: draft.title,
      goal: draft.goal,
      scopeIn,
      scopeOut,
      scopeInMarkdown: bulletsToMarkdownList(scopeIn),
      scopeOutMarkdown: bulletsToMarkdownList(scopeOut),
      successCriteria: draft.successCriteria ?? '',
      rewards: (draft.rewards ?? []).map((r) => ({
        amount: r.amount,
        token: r.token,
      })),
      milestones: (draft.milestones ?? []).map((m) => ({
        name: m.name,
        description: m.description ?? '',
        dueDate: m.dueDate ?? null,
        ownerPersonId: null,
        ownerName: null,
        status: 'not_started',
      })),
      leadName: '',
      selectedLeadPersonId: null,
      members: [],
      targetDate: draft.targetDate ?? null,
      domain: draft.board ?? null,
      deliverables: [],
    },
    messages: [],
    step: firstOpenStep(draft),
    pending: null,
  });
  return parsed.success ? { ok: true, payload: parsed.data } : { ok: false };
}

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
 * corrected) is a new draft, never the old one returned without the change. Keys are compared
 * sorted: the stored payload is `jsonb`, which does not keep the order they were written in.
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
 * Feature function "create a quest draft" for a person acting through an AI client (#2610
 * batch 4b). In order: validate, find the space, apply the write rule (scope, grant, visibility,
 * on-chain member or delegate), check the board, take one write from the person's budget, then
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
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return failure('invalid_input', FIELD_RULES[field] ?? 'Invalid input.', {
      ...(field === 'board' ? { field } : {}),
    });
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
      return failure('invalid_input', FIELD_RULES.board, { field: 'board' });
    }
  }

  // Built before the budget is taken: the input rules above keep every field inside the app's
  // own payload limits, and if one ever did not, the call is refused without spending anything.
  const built = buildQuestDraftPayload(draft);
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
