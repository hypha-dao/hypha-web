import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { runTool } from './run-tool';
import { coreContributorWriteFailureText } from './write-errors';

const T = TOOLS.hypha_post_core_contributor_update;
const P = T.params;

const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const postCoreContributorUpdateInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    text: z.string().trim().min(1).max(2000).describe(P.text),
    links: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(120),
            url: z
              .string()
              .trim()
              .min(1)
              .max(1000)
              .regex(/^https?:\/\//i),
          })
          .strict(),
      )
      .max(8)
      .optional()
      .describe(P.links),
  })
  .strict();

export const postCoreContributorUpdateOutput = z.object({
  spaceSlug: z.string(),
  handle: z.string().describe(T.fields.handle),
  url: z.string().describe(T.fields.url),
});

export function registerPostCoreContributorUpdate(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_post_core_contributor_update',
    {
      title: T.title,
      description: T.description,
      inputSchema: postCoreContributorUpdateInput,
      outputSchema: postCoreContributorUpdateOutput,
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
        'hypha_post_core_contributor_update',
        async (caller) => {
          const r = await deps.features.postCoreContributorUpdate(
            {
              spaceSlug: args.spaceSlug,
              text: args.text,
              ...(args.links !== undefined ? { links: args.links } : {}),
            },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: coreContributorWriteFailureText(r),
              outcome: r.code,
            };
          }
          const u = r.data;
          return {
            ok: true,
            audit: {
              action: 'post',
              spaceId: u.spaceId,
              duplicate: u.duplicate,
            },
            result: {
              spaceSlug: u.spaceSlug,
              handle: u.handle,
              url: deps.coreContributorUrl(u.spaceSlug, u.handle),
            },
          };
        },
        { write: true, timeoutText: ERRORS.coreContributorUpdateTimeout },
      ),
  );
}
