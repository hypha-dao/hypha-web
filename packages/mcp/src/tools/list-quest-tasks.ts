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
import { decodeCursor, encodeCursor } from './cursor';
import { failureText, runTool } from './run-tool';
import { questWriteFailureText } from './write-errors';

const P = TOOLS.hypha_list_quest_tasks.params;
const MAX_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 20;

const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const listQuestTasksInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    questSlug: z.string().min(1).max(255).regex(SLUG).describe(P.questSlug),
    milestone: z.number().int().positive().optional().describe(P.milestone),
    status: z.enum(QUEST_TASK_STATUSES).optional().describe(P.status),
    type: z.enum(QUEST_TASK_TYPES).optional().describe(P.type),
    query: z.string().trim().min(1).max(160).optional().describe(P.query),
    assignee: z.string().trim().min(1).max(120).optional().describe(P.assignee),
    cursor: z.string().max(200).optional().describe(P.cursor),
    pageSize: z
      .number()
      .int()
      .min(1)
      .max(MAX_PAGE_SIZE)
      .optional()
      .describe(P.pageSize),
  })
  .strict();

export const listQuestTasksOutput = z.object({
  items: z.array(questTaskItemSchema),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
  showing: z.number(),
  total: z.number(),
  asOf: z.string(),
});

export function registerListQuestTasks(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_list_quest_tasks',
    {
      title: TOOLS.hypha_list_quest_tasks.title,
      description: TOOLS.hypha_list_quest_tasks.description,
      inputSchema: listQuestTasksInput,
      outputSchema: listQuestTasksOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_list_quest_tasks', async (caller) => {
        const offset = decodeCursor(args.cursor);
        if (offset === null) {
          return {
            ok: false,
            text: ERRORS.invalidCursor,
            outcome: 'bad_input',
          };
        }
        const limit = args.pageSize ?? DEFAULT_PAGE_SIZE;
        const r = await deps.features.listQuestTasks(
          {
            spaceSlug: args.spaceSlug,
            questSlug: args.questSlug,
            milestone: args.milestone,
            status: args.status,
            type: args.type,
            query: args.query,
            assignee: args.assignee,
            paging: { offset, limit },
          },
          caller,
        );
        if (!r.ok) {
          return {
            ok: false,
            text:
              r.code === 'invalid_input'
                ? questWriteFailureText(r, 'task')
                : failureText(r),
            outcome: r.code,
          };
        }
        const items = r.data.items.map((item) =>
          presentQuestTask(item, {
            url: deps.questTaskUrl(args.spaceSlug, r.data.questSlug, item.slug),
          }),
        );
        const hasMore = offset + limit < r.data.total;
        return {
          ok: true,
          itemCount: items.length,
          result: {
            items,
            hasMore,
            nextCursor: hasMore ? encodeCursor(offset + limit) : null,
            showing: items.length,
            total: r.data.total,
            asOf: r.data.asOf,
          },
        };
      }),
  );
}
