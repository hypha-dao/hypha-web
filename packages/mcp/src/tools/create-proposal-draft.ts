import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  presentProposalDraftIssues,
  proposalDraftIssueSchema,
} from '../presentation/proposal-drafts';
import { runTool } from './run-tool';
import { SLUG } from './draft-fields';
import { proposalDraftFailureText } from './write-errors';

const T = TOOLS.hypha_create_proposal_draft;
const P = T.params;

/**
 * A draft's fields differ per proposal type, so they are published as an open object: the type's
 * own rules (the create form's schema) are applied by the feature function, field by field.
 */
export const createProposalDraftInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    proposalType: z.string().min(1).max(64).describe(P.proposalType),
    fields: z.record(z.string(), z.unknown()).describe(P.fields),
  })
  .strict();

export const createProposalDraftOutput = z.object({
  id: z.number().describe(T.fields.id),
  url: z.string().describe(T.fields.url),
  spaceSlug: z.string(),
  proposalType: z.string(),
  duplicate: z.boolean().describe(T.fields.duplicate),
  openIssues: z.array(proposalDraftIssueSchema).describe(T.fields.openIssues),
});

/**
 * Writes a draft and nothing else: no proposal, no document, no transaction. Submitting is what
 * the person does in the app, on the page the returned `url` opens.
 */
export function registerCreateProposalDraft(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_create_proposal_draft',
    {
      title: T.title,
      description: T.description,
      inputSchema: createProposalDraftInput,
      outputSchema: createProposalDraftOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(
        deps,
        'hypha_create_proposal_draft',
        async (caller) => {
          const r = await deps.features.createProposalDraft(
            {
              spaceSlug: args.spaceSlug,
              proposalType: args.proposalType,
              fields: args.fields,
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
              action: 'draft',
              spaceId: r.data.spaceId,
              draftId: r.data.id,
              duplicate: r.data.duplicate,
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
              duplicate: r.data.duplicate,
              openIssues: presentProposalDraftIssues(r.data.openIssues),
            },
          };
        },
        { write: true, timeoutText: ERRORS.proposalDraftTimeout },
      ),
  );
}
