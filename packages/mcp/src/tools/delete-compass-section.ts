import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { runTool } from './run-tool';
import { compassWriteFailureText } from './write-errors';

const T = TOOLS.hypha_delete_compass_section;
const P = T.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const deleteCompassSectionInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    sectionKey: z.string().min(1).max(64).describe(P.sectionKey),
  })
  .strict();

export const deleteCompassSectionOutput = z.object({
  spaceSlug: z.string(),
  sectionKey: z.string(),
  deleted: z.literal(true).describe(T.fields.deleted),
});

export function registerDeleteCompassSection(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_delete_compass_section',
    {
      title: T.title,
      description: T.description,
      inputSchema: deleteCompassSectionInput,
      outputSchema: deleteCompassSectionOutput,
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
        'hypha_delete_compass_section',
        async (caller) => {
          const r = await deps.features.deleteCompassSection(
            {
              spaceSlug: args.spaceSlug,
              sectionKey: args.sectionKey,
            },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: compassWriteFailureText(r, 'delete'),
              outcome: r.code,
            };
          }
          return {
            ok: true,
            audit: {
              action: 'delete',
              spaceId: r.data.spaceId,
            },
            result: {
              spaceSlug: r.data.spaceSlug,
              sectionKey: r.data.sectionKey,
              deleted: true as const,
            },
          };
        },
        { write: true, timeoutText: ERRORS.compassDeleteTimeout },
      ),
  );
}
