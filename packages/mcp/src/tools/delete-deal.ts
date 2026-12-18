import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { runTool } from './run-tool';
import { pipelineFailureText } from './write-errors';

const T = TOOLS.hypha_delete_deal;
const P = T.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const deleteDealInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    dealId: z.number().int().positive().describe(P.dealId),
  })
  .strict();

export const deleteDealOutput = z.object({
  spaceSlug: z.string(),
  dealId: z.number(),
  deleted: z.literal(true).describe(T.fields.deleted),
});

export function registerDeleteDeal(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_delete_deal',
    {
      title: T.title,
      description: T.description,
      inputSchema: deleteDealInput,
      outputSchema: deleteDealOutput,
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
        'hypha_delete_deal',
        async (caller) => {
          const r = await deps.features.deleteDeal(
            { spaceSlug: args.spaceSlug, dealId: args.dealId },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: pipelineFailureText(r, 'delete'),
              outcome: r.code,
            };
          }
          return {
            ok: true,
            audit: {
              action: 'delete',
              spaceId: r.data.spaceId,
              dealId: r.data.dealId,
            },
            result: {
              spaceSlug: r.data.spaceSlug,
              dealId: r.data.dealId,
              deleted: true as const,
            },
          };
        },
        { write: true, timeoutText: ERRORS.pipelineDeleteTimeout },
      ),
  );
}
