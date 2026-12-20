import { z } from 'zod';
import {
  QUEST_TASK_STATUSES,
  QUEST_TASK_TYPES,
} from '../presentation/quest-tasks';
import { QUEST_TEXT_CAPS, safeWebLink } from '../presentation/quests';

export const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const BOARD_SLUG = /^[a-z0-9_]+$/;
const SCOPE_TEXT_LIMIT = 20_000;

export const scopeList = z
  .array(z.string().trim().min(1).max(1000))
  .max(50)
  .refine(
    (items) =>
      items.map((item) => `- ${item}`).join('\n').length <= SCOPE_TEXT_LIMIT,
  );

export const rewardItem = z
  .object({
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
  })
  .strict();

export const deliverableItem = z
  .object({
    name: z.string().trim().min(1).max(200),
    url: z.preprocess(
      (value) =>
        typeof value === 'string' && value.trim() === '' ? null : value,
      z
        .string()
        .trim()
        .max(QUEST_TEXT_CAPS.url)
        .refine((value) => safeWebLink(value) !== null)
        .nullable()
        .optional(),
    ),
    note: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const draftTaskItem = z
  .object({
    title: z.string().trim().min(1).max(160),
    type: z.enum(QUEST_TASK_TYPES).optional(),
    description: z.string().trim().max(20_000).optional(),
    status: z.enum(QUEST_TASK_STATUSES).optional(),
    assignee: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const draftMilestoneItem = z
  .object({
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().max(10_000).optional(),
    dueDate: z.string().trim().regex(ISO_DATE).optional(),
    status: z.enum(['not_started', 'in_progress', 'done']).optional(),
    owner: z.string().trim().min(1).max(120).optional(),
    tasks: z.array(draftTaskItem).max(50).optional(),
  })
  .strict();

export const draftMemberItem = z
  .object({
    handle: z.string().trim().min(1).max(120),
    roleLabel: z.string().trim().max(80).nullable().optional(),
    responsibilities: z
      .array(z.string().trim().min(1).max(800))
      .max(25)
      .optional(),
  })
  .strict();
