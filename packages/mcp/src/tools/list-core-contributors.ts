import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  coreContributorItemSchema,
  presentCoreContributor,
} from '../presentation/core-contributors';
import { failureText, runTool } from './run-tool';

const P = TOOLS.hypha_list_core_contributors.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const listCoreContributorsInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    query: z.string().trim().min(1).max(100).optional().describe(P.query),
    status: z.enum(['active', 'past', 'all']).optional().describe(P.status),
  })
  .strict();

export const listCoreContributorsOutput = z.object({
  spaceSlug: z.string(),
  items: z.array(coreContributorItemSchema),
  showing: z.number(),
  asOf: z.string(),
});

export function registerListCoreContributors(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_list_core_contributors',
    {
      title: TOOLS.hypha_list_core_contributors.title,
      description: TOOLS.hypha_list_core_contributors.description,
      inputSchema: listCoreContributorsInput,
      outputSchema: listCoreContributorsOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_list_core_contributors', async (caller) => {
        const r = await deps.features.listCoreContributors(
          {
            spaceSlug: args.spaceSlug,
            ...(args.query !== undefined ? { query: args.query } : {}),
            ...(args.status !== undefined ? { status: args.status } : {}),
          },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: failureText(r), outcome: r.code };
        }
        const items = r.data.items.map((item) =>
          presentCoreContributor(
            item,
            deps.coreContributorUrl(args.spaceSlug, item.handle),
          ),
        );
        return {
          ok: true,
          itemCount: items.length,
          result: {
            spaceSlug: r.data.spaceSlug,
            items,
            showing: items.length,
            asOf: r.data.asOf,
          },
        };
      }),
  );
}
