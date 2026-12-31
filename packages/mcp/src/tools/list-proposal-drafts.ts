import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  presentProposalDraftListItem,
  proposalDraftListItemSchema,
} from '../presentation/proposal-drafts';
import { runTool } from './run-tool';
import { SLUG } from './draft-fields';
import { proposalDraftFailureText } from './write-errors';

const T = TOOLS.hypha_list_proposal_drafts;

export const listProposalDraftsInput = z
  .object({
    spaceSlug: z
      .string()
      .min(1)
      .max(120)
      .regex(SLUG)
      .optional()
      .describe(T.params.spaceSlug),
    proposalType: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe(T.params.proposalType),
  })
  .strict();

export const listProposalDraftsOutput = z.object({
  items: z.array(proposalDraftListItemSchema),
  asOf: z.string(),
});

export function registerListProposalDrafts(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_list_proposal_drafts',
    {
      title: T.title,
      description: T.description,
      inputSchema: listProposalDraftsInput,
      outputSchema: listProposalDraftsOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_list_proposal_drafts', async (caller) => {
        const r = await deps.features.listProposalDrafts(
          { spaceSlug: args.spaceSlug, proposalType: args.proposalType },
          caller,
        );
        if (!r.ok) {
          return {
            ok: false,
            text: proposalDraftFailureText(r),
            outcome: r.code,
          };
        }
        return {
          ok: true,
          itemCount: r.data.items.length,
          result: {
            items: r.data.items.map((item) =>
              presentProposalDraftListItem(
                item,
                deps.proposalDraftUrl(
                  item.spaceSlug,
                  item.proposalType,
                  item.id,
                ),
              ),
            ),
            asOf: r.data.asOf,
          },
        };
      }),
  );
}
