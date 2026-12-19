import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  presentQuestDraftListItem,
  questDraftListItemSchema,
} from '../presentation/quest-drafts';
import { failureText, runTool } from './run-tool';
import { SLUG } from './draft-fields';

const P = TOOLS.hypha_list_quest_drafts.params;

export const listQuestDraftsInput = z.object({
  spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
});

export const listQuestDraftsOutput = z.object({
  items: z.array(questDraftListItemSchema),
  asOf: z.string(),
});

export function registerListQuestDrafts(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_list_quest_drafts',
    {
      title: TOOLS.hypha_list_quest_drafts.title,
      description: TOOLS.hypha_list_quest_drafts.description,
      inputSchema: listQuestDraftsInput,
      outputSchema: listQuestDraftsOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_list_quest_drafts', async (caller) => {
        const r = await deps.features.listQuestDrafts(
          { spaceSlug: args.spaceSlug },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: failureText(r), outcome: r.code };
        }
        return {
          ok: true,
          itemCount: r.data.items.length,
          result: {
            items: r.data.items.map((item) =>
              presentQuestDraftListItem(
                item,
                deps.questDraftUrl(item.spaceSlug, item.id),
              ),
            ),
            asOf: r.data.asOf,
          },
        };
      }),
  );
}
