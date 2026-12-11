import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { runTool } from './run-tool';
import { questWriteFailureText } from './write-errors';

const T = TOOLS.hypha_delete_quest;
const P = T.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const deleteQuestInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    questSlug: z.string().min(1).max(200).regex(SLUG).describe(P.questSlug),
  })
  .strict();

export const deleteQuestOutput = z.object({
  spaceSlug: z.string(),
  questSlug: z.string(),
  deleted: z.literal(true).describe(T.fields.deleted),
});

export function registerDeleteQuest(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_delete_quest',
    {
      title: T.title,
      description: T.description,
      inputSchema: deleteQuestInput,
      outputSchema: deleteQuestOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(
        deps,
        'hypha_delete_quest',
        async (caller) => {
          const r = await deps.features.deleteQuest(
            {
              spaceSlug: args.spaceSlug,
              questSlug: args.questSlug,
            },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: questWriteFailureText(r, 'delete'),
              outcome: r.code,
            };
          }
          return {
            ok: true,
            audit: {
              action: 'delete',
              spaceId: r.data.spaceId,
              questId: r.data.questId,
            },
            result: {
              spaceSlug: r.data.spaceSlug,
              questSlug: r.data.questSlug,
              deleted: true as const,
            },
          };
        },
        { write: true, timeoutText: ERRORS.questDeleteTimeout },
      ),
  );
}
