import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { runTool } from './run-tool';
import { questWriteFailureText } from './write-errors';

const T = TOOLS.hypha_post_quest_update;
const P = T.params;

const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** The same limits as the feature function (the app's own limits; links are web links only). */
export const postQuestUpdateInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    questSlug: z.string().min(1).max(200).regex(SLUG).describe(P.questSlug),
    text: z.string().trim().min(1).max(2000).describe(P.text),
    milestone: z.number().int().positive().optional().describe(P.milestone),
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

/** Where the update is shown; nothing of the content is echoed back. */
export const postQuestUpdateOutput = z.object({
  spaceSlug: z.string(),
  questSlug: z.string(),
  url: z.string().describe(T.fields.url),
  milestone: z.number().nullable().describe(T.fields.milestone),
});

export function registerPostQuestUpdate(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_post_quest_update',
    {
      title: T.title,
      description: T.description,
      inputSchema: postQuestUpdateInput,
      outputSchema: postQuestUpdateOutput,
      annotations: {
        readOnlyHint: false,
        // It adds a post; nothing existing is changed or removed (the post itself is permanent).
        destructiveHint: false,
        // The same text again is a second post.
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(
        deps,
        'hypha_post_quest_update',
        async (caller) => {
          const r = await deps.features.postQuestUpdate(
            {
              spaceSlug: args.spaceSlug,
              questSlug: args.questSlug,
              text: args.text,
              ...(args.milestone !== undefined
                ? { milestone: args.milestone }
                : {}),
              ...(args.links !== undefined ? { links: args.links } : {}),
            },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: questWriteFailureText(r, 'update'),
              outcome: r.code,
            };
          }
          const u = r.data;
          return {
            ok: true,
            audit: {
              action: 'post',
              spaceId: u.spaceId,
              questId: u.questId,
            },
            result: {
              spaceSlug: u.spaceSlug,
              questSlug: u.questSlug,
              url: deps.questUrl(u.spaceSlug, u.questSlug),
              milestone: u.milestone,
            },
          };
        },
        { write: true, timeoutText: ERRORS.questUpdateTimeout },
      ),
  );
}
