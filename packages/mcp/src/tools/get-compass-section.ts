import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  compassSectionDetailSchema,
  presentCompassSectionDetail,
} from '../presentation/compass';
import { failureText, runTool } from './run-tool';

const P = TOOLS.hypha_get_compass_section.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const getCompassSectionInput = z.object({
  spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
  sectionKey: z.string().min(1).max(64).describe(P.sectionKey),
});

export function registerGetCompassSection(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_get_compass_section',
    {
      title: TOOLS.hypha_get_compass_section.title,
      description: TOOLS.hypha_get_compass_section.description,
      inputSchema: getCompassSectionInput,
      outputSchema: compassSectionDetailSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_get_compass_section', async (caller) => {
        const r = await deps.features.getCompassSection(
          {
            spaceSlug: args.spaceSlug,
            sectionKey: args.sectionKey,
          },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: failureText(r), outcome: r.code };
        }
        return {
          ok: true,
          itemCount: 1,
          result: presentCompassSectionDetail(r.data, {
            sectionUrl: (key) => deps.compassUrl(args.spaceSlug, key),
            proposalUrl: (slug) => deps.proposalUrl(args.spaceSlug, slug),
            proposeUrl: (key) => deps.compassProposeUrl(args.spaceSlug, [key]),
          }),
        };
      }),
  );
}
