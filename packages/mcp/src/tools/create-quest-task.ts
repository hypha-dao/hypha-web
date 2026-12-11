import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  presentQuestTask,
  QUEST_TASK_STATUSES,
  QUEST_TASK_TYPES,
  questTaskItemSchema,
} from '../presentation/quest-tasks';
import { runTool } from './run-tool';
import { questWriteFailureText } from './write-errors';

const T = TOOLS.hypha_create_quest_task;
const P = T.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const createQuestTaskInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    questSlug: z.string().min(1).max(255).regex(SLUG).describe(P.questSlug),
    title: z.string().trim().min(1).max(160).describe(P.title),
    description: z
      .string()
      .trim()
      .max(20_000)
      .optional()
      .describe(P.description),
    milestone: z.number().int().positive().describe(P.milestone),
    status: z.enum(QUEST_TASK_STATUSES).optional().describe(P.status),
    type: z.enum(QUEST_TASK_TYPES).optional().describe(P.type),
    assignees: z
      .array(z.string().trim().min(1).max(120))
      .max(40)
      .optional()
      .describe(P.assignees),
    checklist: z
      .array(
        z
          .object({
            text: z.string().trim().min(1).max(240),
            done: z.boolean().optional(),
          })
          .strict(),
      )
      .max(50)
      .optional()
      .describe(P.checklist),
  })
  .strict();

export const createQuestTaskOutput = questTaskItemSchema.extend({
  spaceSlug: z.string(),
  questSlug: z.string(),
});

export function registerCreateQuestTask(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_create_quest_task',
    {
      title: T.title,
      description: T.description,
      inputSchema: createQuestTaskInput,
      outputSchema: createQuestTaskOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(
        deps,
        'hypha_create_quest_task',
        async (caller) => {
          const r = await deps.features.createQuestTask(
            {
              spaceSlug: args.spaceSlug,
              questSlug: args.questSlug,
              title: args.title,
              description: args.description,
              milestone: args.milestone,
              status: args.status,
              type: args.type,
              assignees: args.assignees,
              checklist: args.checklist,
            },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: questWriteFailureText(r, 'task'),
              outcome: r.code,
            };
          }
          const presented = presentQuestTask(r.data.task, {
            url: deps.questTaskUrl(
              r.data.spaceSlug,
              r.data.questSlug,
              r.data.task.slug,
            ),
          });
          return {
            ok: true,
            audit: {
              action: 'create',
              spaceId: r.data.spaceId,
              questId: r.data.questId,
              taskId: r.data.taskId,
            },
            result: {
              ...presented,
              spaceSlug: r.data.spaceSlug,
              questSlug: r.data.questSlug,
            },
          };
        },
        { write: true, timeoutText: ERRORS.questTaskCreateTimeout },
      ),
  );
}
