import { z } from 'zod';
import type {
  QuestTaskDetail,
  QuestTaskItem,
  QuestTaskSummary,
} from '@hypha-platform/core/server';
import { TOOLS } from '../descriptions';
import { userText } from './user-text';

export const QUEST_TASK_STATUSES = [
  'todo',
  'in_progress',
  'in_review',
  'done',
] as const;
export const QUEST_TASK_TYPES = [
  'design',
  'engineering',
  'research',
  'content',
  'qa',
  'ops',
] as const;

export const QUEST_TASK_TEXT_CAPS = {
  title: 160,
  description: 20_000,
  checklist: 240,
  name: 200,
  milestoneName: 160,
} as const;

const T = TOOLS.hypha_list_quest_tasks.fields;
const G = TOOLS.hypha_get_quest_task.fields;

const assigneeSchema = z.object({
  userText: z.object({
    name: z.string().nullable(),
    truncated: z.array(z.literal('name')),
  }),
});

const checklistItemSchema = z.object({
  done: z.boolean(),
  userText: z.object({
    text: z.string().nullable(),
    truncated: z.array(z.literal('text')),
  }),
});

export const questTaskItemSchema = z.object({
  slug: z.string(),
  url: z.string(),
  status: z.enum(QUEST_TASK_STATUSES),
  type: z.enum(QUEST_TASK_TYPES),
  milestoneOrder: z.number().nullable(),
  assignees: z.array(assigneeSchema),
  checklist: z.array(checklistItemSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
  userText: z
    .object({
      title: z.string().nullable(),
      description: z.string().nullable(),
      milestoneName: z.string().nullable(),
      createdByName: z.string().nullable(),
      truncated: z.array(
        z.enum(['title', 'description', 'milestoneName', 'createdByName']),
      ),
    })
    .describe(T.userText),
});
export type QuestTaskPresented = z.infer<typeof questTaskItemSchema>;

export const questTaskSummarySchema = z.object({
  slug: z.string(),
  status: z.enum(QUEST_TASK_STATUSES),
  type: z.enum(QUEST_TASK_TYPES),
  milestoneOrder: z.number().nullable(),
  checklist: z.object({ done: z.number(), total: z.number() }),
  assignees: z.array(assigneeSchema),
  userText: z.object({
    title: z.string().nullable(),
    truncated: z.array(z.literal('title')),
  }),
});

const activitySchema = z.object({
  kind: z.enum(['created', 'assigned', 'status_changed']),
  createdAt: z.string(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  userText: z.object({
    actorName: z.string().nullable(),
    assigneeName: z.string().nullable(),
    truncated: z.array(z.enum(['actorName', 'assigneeName'])),
  }),
});

export const questTaskDetailSchema = questTaskItemSchema.extend({
  activity: z.array(activitySchema).describe(G.activity),
});
export type QuestTaskDetailPresented = z.infer<typeof questTaskDetailSchema>;

function presentAssignees(names: string[]) {
  return names.map((name) => ({
    userText: userText<'name'>({
      name: { value: name, max: QUEST_TASK_TEXT_CAPS.name },
    }),
  }));
}

export function presentQuestTask(
  item: QuestTaskItem,
  ctx: { url: string },
): QuestTaskPresented {
  return {
    slug: item.slug,
    url: ctx.url,
    status: item.status,
    type: item.type,
    milestoneOrder: item.milestoneOrder,
    assignees: presentAssignees(item.assignees),
    checklist: item.checklist.map((entry) => ({
      done: entry.done,
      userText: userText<'text'>({
        text: { value: entry.text, max: QUEST_TASK_TEXT_CAPS.checklist },
      }),
    })),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    userText: userText<
      'title' | 'description' | 'milestoneName' | 'createdByName'
    >({
      title: { value: item.title, max: QUEST_TASK_TEXT_CAPS.title },
      description: {
        atWordBoundary: true,
        value: item.description === '' ? null : item.description,
        max: QUEST_TASK_TEXT_CAPS.description,
      },
      milestoneName: {
        value: item.milestoneName,
        max: QUEST_TASK_TEXT_CAPS.milestoneName,
      },
      createdByName: {
        value: item.createdByName,
        max: QUEST_TASK_TEXT_CAPS.name,
      },
    }),
  };
}

export function presentQuestTaskSummary(
  item: QuestTaskSummary,
): z.infer<typeof questTaskSummarySchema> {
  return {
    slug: item.slug,
    status: item.status,
    type: item.type,
    milestoneOrder: item.milestoneOrder,
    checklist: item.checklist,
    assignees: presentAssignees(item.assignees),
    userText: userText<'title'>({
      title: { value: item.title, max: QUEST_TASK_TEXT_CAPS.title },
    }),
  };
}

export function presentQuestTaskDetail(
  item: QuestTaskDetail,
  ctx: { url: string },
): QuestTaskDetailPresented {
  return {
    ...presentQuestTask(item, ctx),
    activity: item.activity.map((entry) => ({
      kind: entry.kind,
      createdAt: entry.createdAt,
      from: entry.from,
      to: entry.to,
      userText: userText<'actorName' | 'assigneeName'>({
        actorName: {
          value: entry.actorName === '' ? null : entry.actorName,
          max: QUEST_TASK_TEXT_CAPS.name,
        },
        assigneeName: {
          value: entry.assigneeName,
          max: QUEST_TASK_TEXT_CAPS.name,
        },
      }),
    })),
  };
}
