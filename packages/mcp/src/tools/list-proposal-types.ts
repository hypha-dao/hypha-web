import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  presentProposalType,
  proposalTypeSchema,
} from '../presentation/proposal-drafts';
import { runTool } from './run-tool';
import { proposalDraftFailureText } from './write-errors';

const T = TOOLS.hypha_list_proposal_types;

export const listProposalTypesInput = z
  .object({
    proposalType: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe(T.params.proposalType),
  })
  .strict();

export const listProposalTypesOutput = z.object({
  items: z.array(proposalTypeSchema),
});

export function registerListProposalTypes(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_list_proposal_types',
    {
      title: T.title,
      description: T.description,
      inputSchema: listProposalTypesInput,
      outputSchema: listProposalTypesOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_list_proposal_types', async (caller) => {
        const r = await deps.features.listProposalDraftTypes(
          { proposalType: args.proposalType },
          caller,
        );
        if (!r.ok) {
          return {
            ok: false,
            text: proposalDraftFailureText(r),
            outcome: r.code,
          };
        }
        const full = args.proposalType !== undefined;
        return {
          ok: true,
          itemCount: r.data.items.length,
          result: {
            items: r.data.items.map((type) => presentProposalType(type, full)),
          },
        };
      }),
  );
}
