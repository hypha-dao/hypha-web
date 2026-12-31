import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  presentProposalDraftIssues,
  proposalDraftIssueSchema,
} from '../presentation/proposal-drafts';
import { runTool } from './run-tool';
import { proposalDraftFailureText } from './write-errors';

const T = TOOLS.hypha_update_proposal_draft;
const P = T.params;

export const updateProposalDraftInput = z
  .object({
    draftId: z.number().int().positive().describe(P.draftId),
    fields: z.record(z.string(), z.unknown()).describe(P.fields),
    expectedUpdatedAt: z
      .string()
      .min(1)
      .max(40)
      .optional()
      .describe(P.expectedUpdatedAt),
  })
  .strict();

export const updateProposalDraftOutput = z.object({
  id: z.number(),
  url: z.string().describe(T.fields.url),
  spaceSlug: z.string(),
  proposalType: z.string(),
  updatedAt: z.string().describe(T.fields.updatedAt),
  changed: z.array(z.string()).describe(T.fields.changed),
  openIssues: z.array(proposalDraftIssueSchema).describe(T.fields.openIssues),
});

/** Changes a draft and nothing else: no proposal, no document, no transaction. */
export function registerUpdateProposalDraft(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_update_proposal_draft',
    {
      title: T.title,
      description: T.description,
      inputSchema: updateProposalDraftInput,
      outputSchema: updateProposalDraftOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(
        deps,
        'hypha_update_proposal_draft',
        async (caller) => {
          const r = await deps.features.updateProposalDraft(
            {
              draftId: args.draftId,
              fields: args.fields,
              expectedUpdatedAt: args.expectedUpdatedAt,
            },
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
              action: 'update',
              spaceId: r.data.spaceId,
              draftId: r.data.id,
              fields: r.data.changed,
              changed: true,
            },
            result: {
              id: r.data.id,
              url: deps.proposalDraftUrl(
                r.data.spaceSlug,
                r.data.proposalType,
                r.data.id,
              ),
              spaceSlug: r.data.spaceSlug,
              proposalType: r.data.proposalType,
              updatedAt: r.data.updatedAt,
              changed: r.data.changed,
              openIssues: presentProposalDraftIssues(r.data.openIssues),
            },
          };
        },
        { write: true, timeoutText: ERRORS.proposalDraftEditTimeout },
      ),
  );
}
