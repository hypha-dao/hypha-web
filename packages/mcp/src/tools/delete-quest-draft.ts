import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { runTool } from './run-tool';
import { questWriteFailureText } from './write-errors';
import { SLUG } from './draft-fields';

const T = TOOLS.hypha_delete_quest_draft;
const P = T.params;

export const deleteQuestDraftInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    draftId: z.number().int().positive().describe(P.draftId),
  })
  .strict();

export const deleteQuestDraftOutput = z.object({
  deleted: z.boolean().describe(T.fields.deleted),
  spaceSlug: z.string(),
  draftId: z.number(),
});

export function registerDeleteQuestDraft(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_delete_quest_draft',
    {
      title: T.title,
      description: T.description,
      inputSchema: deleteQuestDraftInput,
      outputSchema: deleteQuestDraftOutput,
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
        'hypha_delete_quest_draft',
        async (caller) => {
          const r = await deps.features.deleteQuestDraft(
            { spaceSlug: args.spaceSlug, draftId: args.draftId },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: questWriteFailureText(r, 'draft'),
              outcome: r.code,
            };
          }
          return {
            ok: true,
            audit: {
              action: 'delete',
              spaceId: r.data.spaceId,
              draftId: r.data.draftId,
            },
            result: {
              deleted: true,
              spaceSlug: r.data.spaceSlug,
              draftId: r.data.draftId,
            },
          };
        },
        { write: true, timeoutText: ERRORS.questDraftDeleteTimeout },
      ),
  );
}
