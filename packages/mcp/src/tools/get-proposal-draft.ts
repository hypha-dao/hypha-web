import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  presentProposalDraftDetail,
  proposalDraftDetailSchema,
} from '../presentation/proposal-drafts';
import { failureText, runTool } from './run-tool';

const T = TOOLS.hypha_get_proposal_draft;

export const getProposalDraftInput = z
  .object({
    draftId: z.number().int().positive().describe(T.params.draftId),
  })
  .strict();

export const getProposalDraftOutput = proposalDraftDetailSchema;

export function registerGetProposalDraft(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_get_proposal_draft',
    {
      title: T.title,
      description: T.description,
      inputSchema: getProposalDraftInput,
      outputSchema: getProposalDraftOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_get_proposal_draft', async (caller) => {
        const r = await deps.features.getProposalDraft(
          { draftId: args.draftId },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: failureText(r), outcome: r.code };
        }
        return {
          ok: true,
          result: presentProposalDraftDetail(
            r.data,
            deps.proposalDraftUrl(
              r.data.spaceSlug,
              r.data.proposalType,
              r.data.id,
            ),
          ),
        };
      }),
  );
}
