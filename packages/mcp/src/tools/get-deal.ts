import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { dealDetailSchema, presentDealDetail } from '../presentation/pipeline';
import { runTool } from './run-tool';
import { pipelineFailureText } from './write-errors';

const P = TOOLS.hypha_get_deal.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const getDealInput = z.object({
  spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
  dealId: z.number().int().positive().describe(P.dealId),
});

export function registerGetDeal(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_get_deal',
    {
      title: TOOLS.hypha_get_deal.title,
      description: TOOLS.hypha_get_deal.description,
      inputSchema: getDealInput,
      outputSchema: dealDetailSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_get_deal', async (caller) => {
        const r = await deps.features.getDeal(
          { spaceSlug: args.spaceSlug, dealId: args.dealId },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: pipelineFailureText(r), outcome: r.code };
        }
        return {
          ok: true,
          itemCount: 1,
          result: presentDealDetail(
            r.data,
            deps.dealUrl(r.data.spaceSlug, r.data.dealId),
          ),
        };
      }),
  );
}
