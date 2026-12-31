import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { runTool } from './run-tool';
import { proposalDraftFailureText } from './write-errors';

const T = TOOLS.hypha_delete_proposal_draft;

export const deleteProposalDraftInput = z
  .object({
    draftId: z.number().int().positive().describe(T.params.draftId),
  })
  .strict();

export const deleteProposalDraftOutput = z.object({
  deleted: z.boolean().describe(T.fields.deleted),
  spaceSlug: z.string(),
  draftId: z.number(),
});

export function registerDeleteProposalDraft(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_delete_proposal_draft',
    {
      title: T.title,
      description: T.description,
      inputSchema: deleteProposalDraftInput,
      outputSchema: deleteProposalDraftOutput,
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
        'hypha_delete_proposal_draft',
        async (caller) => {
          const r = await deps.features.deleteProposalDraft(
            { draftId: args.draftId },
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
        { write: true, timeoutText: ERRORS.proposalDraftDeleteTimeout },
      ),
  );
}
