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

const T = TOOLS.hypha_update_quest_task;
const P = T.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const updateQuestTaskInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    questSlug: z.string().min(1).max(255).regex(SLUG).describe(P.questSlug),
    taskSlug: z.string().min(1).max(255).regex(SLUG).describe(P.taskSlug),
    title: z.string().trim().min(1).max(160).optional().describe(P.title),
    description: z
      .string()
      .trim()
      .max(20_000)
      .optional()
      .describe(P.description),
    milestone: z.number().int().positive().optional().describe(P.milestone),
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

export const updateQuestTaskOutput = questTaskItemSchema.extend({
  spaceSlug: z.string(),
  questSlug: z.string(),
  changed: z.array(z.string()).describe(T.fields.changed),
});

export function registerUpdateQuestTask(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_update_quest_task',
    {
      title: T.title,
      description: T.description,
      inputSchema: updateQuestTaskInput,
      outputSchema: updateQuestTaskOutput,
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
        'hypha_update_quest_task',
        async (caller) => {
          const r = await deps.features.updateQuestTask(
            {
              spaceSlug: args.spaceSlug,
              questSlug: args.questSlug,
              taskSlug: args.taskSlug,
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
              action: 'update',
              spaceId: r.data.spaceId,
              questId: r.data.questId,
              taskId: r.data.taskId,
              fields: r.data.fields,
            },
            result: {
              ...presented,
              spaceSlug: r.data.spaceSlug,
              questSlug: r.data.questSlug,
              changed: r.data.fields,
            },
          };
        },
        { write: true, timeoutText: ERRORS.questTaskUpdateTimeout },
      ),
  );
}
