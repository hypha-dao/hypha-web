import 'server-only';

import { z } from 'zod';

import type { WriteCtx } from '../../data-access/types';
import {
  readQuestsListing,
  updateQuestTaskRecord,
} from '../../data-access/quests';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import {
  decideSpaceWrite,
  type WriteAccessDeps,
} from '../../access/write-access';
import {
  questTaskWriteRateKey,
  requireWriteClient,
  type WriteRateLimiter,
} from '../write-guards';
import { QUESTS_WRITE_SCOPE } from '../create-quest-draft/scope';
import { canEditQuestTasks } from '../../space-quests/detail-sections';
import {
  QUEST_TASK_STATUSES,
  QUEST_TASK_TYPES,
} from '../../space-quests/constants';
import { resolveHandlesToPeople } from '../mention-people';
import {
  milestoneByTaskId,
  presentQuestTaskItem,
  type QuestTaskItem,
} from '../list-quest-tasks';

const checklistItemSchema = z.object({
  text: z.string().trim().min(1).max(240),
  done: z.boolean().optional(),
});

const updateQuestTaskSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    questSlug: z.string().trim().min(1).max(200),
    taskSlug: z.string().trim().min(1).max(255),
    title: z.string().trim().min(1).max(160).optional(),
    description: z.string().max(20_000).optional(),
    milestone: z.number().int().positive().optional(),
    status: z.enum(QUEST_TASK_STATUSES).optional(),
    type: z.enum(QUEST_TASK_TYPES).optional(),
    assignees: z.array(z.string().trim().min(1).max(120)).max(40).optional(),
    checklist: z.array(checklistItemSchema).max(50).optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.description !== undefined ||
      value.milestone !== undefined ||
      value.status !== undefined ||
      value.type !== undefined ||
      value.assignees !== undefined ||
      value.checklist !== undefined,
    { message: 'At least one field to change is required.' },
  );

export type UpdateQuestTaskInput = z.input<typeof updateQuestTaskSchema>;

export type UpdatedQuestTask = {
  spaceId: number;
  questId: number;
  taskId: number;
  spaceSlug: string;
  questSlug: string;
  task: QuestTaskItem;
  fields: string[];
};

export type UpdateQuestTaskDeps = {
  rateLimiter: WriteRateLimiter;
  readMembership?: WriteAccessDeps['readMembership'];
};

const FIELD_RULES: Record<string, string> = {
  spaceSlug: 'The space slug is required.',
  questSlug: 'The quest slug is required.',
  taskSlug: 'The task slug is required.',
  title: 'The title must be 1 to 160 characters.',
  description: 'The description must be at most 20,000 characters.',
  milestone: 'The milestone must be the number of one of the quest milestones.',
  status: 'The status must be todo, in_progress, in_review or done.',
  type: 'The type must be design, engineering, research, content, qa or ops.',
  assignees:
    'At most 40 people, each a member or delegate named by the handle from hypha_list_members.',
  checklist: 'At most 50 checklist items, each 1 to 240 characters.',
};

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

const PATCH_FIELDS = [
  'title',
  'description',
  'milestone',
  'status',
  'type',
  'assignees',
  'checklist',
] as const;

/**
 * Feature function "update a quest task" for a person acting through an AI client. Only the
 * fields given are changed; a field left out stays as it is. `assignees` and `checklist`
 * replace the whole list. Access matches create: quest lead or members, on an active or paused
 * quest, with `quests:write`. Tasks cannot be deleted here.
 */
export async function updateQuestTask(
  input: UpdateQuestTaskInput,
  ctx: WriteCtx,
  { rateLimiter, readMembership }: UpdateQuestTaskDeps,
): Promise<{ ok: true; data: UpdatedQuestTask } | Failure> {
  const who = requireWriteClient(ctx);
  if (!who.ok) return who;
  const { personId } = who;
  if (ctx.actor.kind !== 'user') {
    return failure('unauthenticated', 'A verified user is required.');
  }
  const person = ctx.actor.person;

  const parsed = updateQuestTaskSchema.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return failure('invalid_input', FIELD_RULES[field] ?? 'Invalid input.', {
      ...(field === 'milestone' ||
      field === 'assignees' ||
      field === 'checklist'
        ? { field }
        : {}),
    });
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
  if (quest.status === 'archived') {
    return failure('archived', 'The quest is archived.');
  }
  if (quest.status !== 'active' && quest.status !== 'paused') {
    return failure('not_active', 'The quest is not active.');
  }
  if (!canEditQuestTasks({ id: personId, name: displayName(person) }, quest)) {
    return failure(
      'forbidden',
      'Only the quest lead and quest members can create or edit tasks.',
      { field: 'quest' },
    );
  }

  let milestoneId: number | undefined;
  if (data.milestone !== undefined) {
    const milestone = quest.milestones.find(
      (item) => item.order === data.milestone,
    );
    if (!milestone) {
      return failure('invalid_input', FIELD_RULES.milestone, {
        field: 'milestone',
      });
    }
    milestoneId = milestone.id;
  }

  let assigneeIds: number[] | undefined;
  if (data.assignees !== undefined) {
    const resolved = await resolveHandlesToPeople(ctx, {
      web3SpaceId:
        typeof space.web3SpaceId === 'number' ? space.web3SpaceId : null,
      slugs: data.assignees,
      field: 'assignees',
    });
    if (!resolved.ok) return resolved;
    assigneeIds = resolved.people.map((row) => row.id);
  }

  const slot = await rateLimiter.take(questTaskWriteRateKey(personId));
  if (!slot.ok) {
    return failure('rate_limited', 'Too many quest task writes.', {
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const updated = await updateQuestTaskRecord(ctx, {
    spaceSlug: space.slug,
    questSlug: data.questSlug,
    taskSlug: data.taskSlug,
    patch: {
      title: data.title,
      description: data.description,
      milestoneId,
      status: data.status,
      type: data.type,
      assigneeIds,
      checklist: data.checklist?.map((item, index) => ({
        text: item.text,
        done: item.done ?? false,
        order: index,
      })),
    },
    actor: {
      id: personId,
      name: displayName(person),
      avatarUrl: person.avatarUrl ?? null,
    },
  });
  if (!updated.ok) {
    switch (updated.error) {
      case 'archived':
        return failure('archived', 'The quest is archived.');
      case 'not_active':
        return failure('not_active', 'The quest is not active.');
      case 'forbidden':
        return failure(
          'forbidden',
          'Only the quest lead and quest members can create or edit tasks.',
          { field: 'quest' },
        );
      case 'invalid_input':
        if (updated.reason === 'assignees') {
          return failure('invalid_input', FIELD_RULES.assignees, {
            field: 'assignees',
          });
        }
        if (updated.reason === 'roster_unavailable') {
          return failure(
            'invalid_input',
            'The space members could not be read right now. Try again later.',
            { field: 'assigneesRosterUnavailable' },
          );
        }
        return failure('invalid_input', FIELD_RULES.milestone, {
          field: 'milestone',
        });
      default:
        return failure('not_found', 'Task not found');
    }
  }

  const fields = PATCH_FIELDS.filter((name) => data[name] !== undefined);
  return {
    ok: true,
    data: {
      spaceId: space.id,
      questId: quest.id,
      taskId: updated.task.id,
      spaceSlug: space.slug,
      questSlug: data.questSlug,
      task: presentQuestTaskItem(updated.task, milestoneByTaskId(quest)),
      fields: [...fields],
    },
  };
}
