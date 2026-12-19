import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import {
  getSpaceQuestDraftForViewer,
  saveSpaceQuestDraftRecord,
} from '../../data-access/quests';
import { readSignalWorkflowConfig } from '../../data-access/signals';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import { QUEST_GOAL_LIMIT } from '../../space-quests/constants';
import { QUESTS_WRITE_SCOPE } from '../create-quest-draft/scope';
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
  peopleFromStoredDraft,
  resolveDraftPeople,
  rewardInput,
  scopeList,
  type BuiltDraftPeople,
} from '../create-quest-draft';
import {
  questDraftRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';

const HANDLE = z.string().trim().min(1).max(120);

const updateQuestDraftSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    draftId: z.number().int().positive(),
    title: z.string().trim().min(1).max(200).optional(),
    goal: z.string().trim().min(1).max(QUEST_GOAL_LIMIT).optional(),
    scopeIn: scopeList.optional(),
    scopeOut: scopeList.optional(),
    successCriteria: z.string().trim().max(20_000).optional(),
    milestones: z.array(draftMilestoneInput).max(30).optional(),
    rewards: z.array(rewardInput).max(12).optional(),
    targetDate: isoDate.nullable().optional(),
    board: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(BOARD_SLUG)
      .nullable()
      .optional(),
    lead: HANDLE.nullable().optional(),
    members: z.array(draftMemberInput).max(50).optional(),
    deliverables: z.array(deliverableInput).max(40).optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.goal !== undefined ||
      value.scopeIn !== undefined ||
      value.scopeOut !== undefined ||
      value.successCriteria !== undefined ||
      value.milestones !== undefined ||
      value.rewards !== undefined ||
      value.targetDate !== undefined ||
      value.board !== undefined ||
      value.lead !== undefined ||
      value.members !== undefined ||
      value.deliverables !== undefined,
    { message: 'empty', path: ['empty'] },
  );

export type UpdateQuestDraftInput = z.input<typeof updateQuestDraftSchema>;

export const QUEST_DRAFT_UPDATE_CHANGED = [
  'title',
  'goal',
  'scopeIn',
  'scopeOut',
  'successCriteria',
  'rewards',
  'targetDate',
  'board',
  'lead',
  'milestones',
  'members',
  'deliverables',
] as const;
export type QuestDraftUpdateChanged =
  (typeof QUEST_DRAFT_UPDATE_CHANGED)[number];

export type UpdatedQuestDraft = {
  spaceId: number;
  draftId: number;
  spaceSlug: string;
  updatedAt: string;
  changed: QuestDraftUpdateChanged[];
};

export type UpdateQuestDraftDeps = {
  rateLimiter: WriteRateLimiter;
  readMembership?: WriteAccessDeps['readMembership'];
};

/**
 * Feature function "update a quest draft" for a person acting through an AI client. The person
 * must be able to see the draft (author, invited lead or invited member). People are named by
 * handle; a field left out stays as stored. The collaborative `expectedUpdatedAt` comes from
 * the draft this call loaded.
 */
export async function updateQuestDraft(
  input: UpdateQuestDraftInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: UpdateQuestDraftDeps,
): Promise<{ ok: true; data: UpdatedQuestDraft } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const { personId } = who;

  const parsed = updateQuestDraftSchema.safeParse(input);
  if (!parsed.success) {
    return draftFieldError(firstDraftIssueField(parsed.error));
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

  const record = await getSpaceQuestDraftForViewer(ctx, {
    spaceSlug: space.slug,
    draftId: data.draftId,
    viewerPersonId: personId,
  });
  if (!record) return failure('not_found', 'Draft not found');

  if (data.board) {
    const workflow = await readSignalWorkflowConfig(ctx, { spaceId: space.id });
    if (!workflow.boards.some((b) => b.slug === data.board && !b.archived)) {
      return failure('invalid_input', DRAFT_FIELD_RULES.board, {
        field: 'board',
      });
    }
  }

  const stored = record.payload.draft;
  let people: BuiltDraftPeople = peopleFromStoredDraft(stored);

  const web3SpaceId =
    typeof space.web3SpaceId === 'number' ? space.web3SpaceId : null;

  if (data.lead !== undefined) {
    if (data.lead === null) {
      people = { ...people, leadPersonId: null, leadName: '' };
    } else {
      const resolved = await resolveDraftPeople(ctx, web3SpaceId, {
        lead: data.lead,
      });
      if (!resolved.ok) return resolved;
      people = {
        ...people,
        leadPersonId: resolved.people.leadPersonId,
        leadName: resolved.people.leadName,
      };
    }
  }

  if (data.members !== undefined) {
    const resolved = await resolveDraftPeople(ctx, web3SpaceId, {
      members: data.members,
    });
    if (!resolved.ok) return resolved;
    people = { ...people, members: resolved.people.members };
  }

  if (data.milestones !== undefined) {
    const resolved = await resolveDraftPeople(ctx, web3SpaceId, {
      milestones: data.milestones,
    });
    if (!resolved.ok) return resolved;
    people = { ...people, milestones: resolved.people.milestones };
  }

  const merged = {
    title: data.title ?? stored.name,
    goal: data.goal ?? stored.goal,
    scopeIn: data.scopeIn ?? stored.scopeIn,
    scopeOut: data.scopeOut ?? stored.scopeOut,
    successCriteria: data.successCriteria ?? stored.successCriteria,
    rewards: data.rewards ?? stored.rewards,
    targetDate:
      data.targetDate === undefined ? stored.targetDate : data.targetDate,
    board: data.board === undefined ? stored.domain : data.board,
    deliverables: data.deliverables ?? stored.deliverables ?? [],
  };

  const built = buildQuestDraftPayload(merged, people);
  if (!built.ok) return failure('invalid_input', 'Invalid input.');
  // Keep the Helper thread, its current step, and any waiting suggestion the
  // app stored; this path only changes the draft fields the caller named.
  const payload = {
    ...built.payload,
    messages: record.payload.messages,
    pending: record.payload.pending,
    step: record.payload.step,
  };

  const changed: QuestDraftUpdateChanged[] = [];
  if (data.title !== undefined) changed.push('title');
  if (data.goal !== undefined) changed.push('goal');
  if (data.scopeIn !== undefined) changed.push('scopeIn');
  if (data.scopeOut !== undefined) changed.push('scopeOut');
  if (data.successCriteria !== undefined) changed.push('successCriteria');
  if (data.rewards !== undefined) changed.push('rewards');
  if (data.targetDate !== undefined) changed.push('targetDate');
  if (data.board !== undefined) changed.push('board');
  if (data.lead !== undefined) changed.push('lead');
  if (data.milestones !== undefined) changed.push('milestones');
  if (data.members !== undefined) changed.push('members');
  if (data.deliverables !== undefined) changed.push('deliverables');

  const slot = await rateLimiter.take(
    questDraftRateKey(ctx.channelId, personId),
  );
  if (!slot.ok) {
    return failure('rate_limited', 'Too many quest drafts written.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const saved = await saveSpaceQuestDraftRecord(ctx, {
    spaceSlug: space.slug,
    authorPersonId: personId,
    id: record.id,
    payload,
    expectedUpdatedAt: record.updatedAt,
  });
  if (!saved.ok) {
    if (saved.error === 'conflict') {
      return failure('conflict', 'The draft changed while this edit ran.', {
        field: 'draft',
      });
    }
    return failure('not_found', 'Draft not found');
  }

  return {
    ok: true,
    data: {
      spaceId: space.id,
      draftId: saved.draft.id,
      spaceSlug: space.slug,
      updatedAt: saved.draft.updatedAt,
      changed,
    },
  };
}
