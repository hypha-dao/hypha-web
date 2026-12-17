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

const T = TOOLS.hypha_create_compass_section;
const P = T.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const createCompassSectionInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    title: z.string().trim().min(1).max(80).optional().describe(P.title),
    markdown: z.string().max(80_000).optional().describe(P.markdown),
    restoreSectionKey: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe(P.restoreSectionKey),
  })
  .strict();

export const createCompassSectionOutput = compassSectionItemSchema.extend({
  spaceSlug: z.string(),
  key: z.string().describe(T.fields.key),
});

export function registerCreateCompassSection(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_create_compass_section',
    {
      title: T.title,
      description: T.description,
      inputSchema: createCompassSectionInput,
      outputSchema: createCompassSectionOutput,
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
        'hypha_create_compass_section',
        async (caller) => {
          const r = await deps.features.createCompassSection(
            args.restoreSectionKey
              ? {
                  spaceSlug: args.spaceSlug,
                  restoreSectionKey: args.restoreSectionKey,
                }
              : {
                  spaceSlug: args.spaceSlug,
                  title: args.title ?? '',
                  markdown: args.markdown,
                },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: compassWriteFailureText(r, 'create'),
              outcome: r.code,
            };
          }
          const s = r.data;
          return {
            ok: true,
            audit: {
              action: 'create',
              spaceId: s.spaceId,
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
        { write: true, timeoutText: ERRORS.compassCreateTimeout },
      ),
  );
}
