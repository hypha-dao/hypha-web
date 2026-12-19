import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  presentQuestDraftDetail,
  questDraftDetailSchema,
} from '../presentation/quest-drafts';
import { failureText, runTool } from './run-tool';
import { SLUG } from './draft-fields';

const P = TOOLS.hypha_get_quest_draft.params;

export const getQuestDraftInput = z.object({
  spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
  draftId: z.number().int().positive().describe(P.draftId),
});

export const getQuestDraftOutput = questDraftDetailSchema;

export function registerGetQuestDraft(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_get_quest_draft',
    {
      title: TOOLS.hypha_get_quest_draft.title,
      description: TOOLS.hypha_get_quest_draft.description,
      inputSchema: getQuestDraftInput,
      outputSchema: getQuestDraftOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_get_quest_draft', async (caller) => {
        const r = await deps.features.getQuestDraft(
          { spaceSlug: args.spaceSlug, draftId: args.draftId },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: failureText(r), outcome: r.code };
        }
        return {
          ok: true,
          result: presentQuestDraftDetail(
            r.data,
            deps.questDraftUrl(r.data.spaceSlug, r.data.id),
          ),
        };
      }),
  );
}
