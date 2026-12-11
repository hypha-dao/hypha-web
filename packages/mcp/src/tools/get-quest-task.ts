import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  presentQuestTaskDetail,
  questTaskDetailSchema,
} from '../presentation/quest-tasks';
import { failureText, runTool } from './run-tool';

const P = TOOLS.hypha_get_quest_task.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const getQuestTaskInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    questSlug: z.string().min(1).max(255).regex(SLUG).describe(P.questSlug),
    taskSlug: z.string().min(1).max(255).regex(SLUG).describe(P.taskSlug),
  })
  .strict();

export function registerGetQuestTask(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_get_quest_task',
    {
      title: TOOLS.hypha_get_quest_task.title,
      description: TOOLS.hypha_get_quest_task.description,
      inputSchema: getQuestTaskInput,
      outputSchema: questTaskDetailSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_get_quest_task', async (caller) => {
        const r = await deps.features.getQuestTask(
          {
            spaceSlug: args.spaceSlug,
            questSlug: args.questSlug,
            taskSlug: args.taskSlug,
          },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: failureText(r), outcome: r.code };
        }
        return {
          ok: true,
          itemCount: 1,
          result: presentQuestTaskDetail(r.data, {
            url: deps.questTaskUrl(args.spaceSlug, args.questSlug, r.data.slug),
          }),
        };
      }),
  );
}
