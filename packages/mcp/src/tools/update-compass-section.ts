import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  compassSectionItemSchema,
  presentCompassSection,
} from '../presentation/compass';
import { runTool } from './run-tool';
import { compassWriteFailureText } from './write-errors';

const T = TOOLS.hypha_update_compass_section;
const P = T.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const updateCompassSectionInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    sectionKey: z.string().min(1).max(64).describe(P.sectionKey),
    markdown: z.string().max(80_000).optional().describe(P.markdown),
    pendingChange: z
      .enum(['remove'])
      .nullable()
      .optional()
      .describe(P.pendingChange),
  })
  .strict();

export const updateCompassSectionOutput = compassSectionItemSchema.extend({
  spaceSlug: z.string(),
});

export function registerUpdateCompassSection(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_update_compass_section',
    {
      title: T.title,
      description: T.description,
      inputSchema: updateCompassSectionInput,
      outputSchema: updateCompassSectionOutput,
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
        'hypha_update_compass_section',
        async (caller) => {
          const r = await deps.features.updateCompassSection(
            {
              spaceSlug: args.spaceSlug,
              sectionKey: args.sectionKey,
              markdown: args.markdown,
              pendingChange: args.pendingChange,
            },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: compassWriteFailureText(r, 'update'),
              outcome: r.code,
            };
          }
          const s = r.data;
          return {
            ok: true,
            audit: {
              action: 'update',
              spaceId: s.spaceId,
              fields: s.fields,
            },
            result: {
              ...presentCompassSection(
                s,
                {
                  sectionUrl: (key) => deps.compassUrl(s.spaceSlug, key),
                  proposalUrl: (slug) => deps.proposalUrl(s.spaceSlug, slug),
                  proposeUrl: (key) =>
                    deps.compassProposeUrl(s.spaceSlug, [key]),
                },
                'full',
              ),
              spaceSlug: s.spaceSlug,
            },
          };
        },
        { write: true, timeoutText: ERRORS.compassUpdateTimeout },
      ),
  );
}
