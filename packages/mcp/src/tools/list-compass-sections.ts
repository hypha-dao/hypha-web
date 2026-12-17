import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  COMPASS_FILTERS,
  compassCountsSchema,
  compassRemovedSchema,
  compassSectionItemSchema,
  presentCompassRemoved,
  presentCompassSection,
} from '../presentation/compass';
import { failureText, runTool } from './run-tool';

const P = TOOLS.hypha_list_compass_sections.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const listCompassSectionsInput = z.object({
  spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
  filter: z.enum(COMPASS_FILTERS).optional().describe(P.filter),
  text: z.enum(['none', 'excerpt', 'full']).optional().describe(P.text),
});

export const listCompassSectionsOutput = z.object({
  items: z.array(compassSectionItemSchema),
  removed: z.array(compassRemovedSchema),
  counts: compassCountsSchema,
  asOf: z.string(),
});

export function registerListCompassSections(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_list_compass_sections',
    {
      title: TOOLS.hypha_list_compass_sections.title,
      description: TOOLS.hypha_list_compass_sections.description,
      inputSchema: listCompassSectionsInput,
      outputSchema: listCompassSectionsOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_list_compass_sections', async (caller) => {
        const r = await deps.features.listCompassSections(
          {
            spaceSlug: args.spaceSlug,
            filter: args.filter,
          },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: failureText(r), outcome: r.code };
        }
        const urls = {
          sectionUrl: (key: string) => deps.compassUrl(args.spaceSlug, key),
          proposalUrl: (slug: string) => deps.proposalUrl(args.spaceSlug, slug),
          proposeUrl: (key: string) =>
            deps.compassProposeUrl(args.spaceSlug, [key]),
        };
        const text = args.text ?? 'excerpt';
        return {
          ok: true,
          itemCount: r.data.items.length,
          result: {
            items: r.data.items.map((item) =>
              presentCompassSection(item, urls, text),
            ),
            removed: r.data.removed.map((item) =>
              presentCompassRemoved(item, urls.sectionUrl),
            ),
            counts: r.data.counts,
            asOf: r.data.asOf,
          },
        };
      }),
  );
}
