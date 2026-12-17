import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { runTool } from './run-tool';
import { compassWriteFailureText } from './write-errors';

const T = TOOLS.hypha_comment_compass_section;
const P = T.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const commentCompassSectionInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    sectionKey: z.string().min(1).max(64).describe(P.sectionKey),
    text: z.string().trim().min(1).max(4000).describe(P.text),
  })
  .strict();

export const commentCompassSectionOutput = z.object({
  spaceSlug: z.string(),
  sectionKey: z.string(),
  url: z.string(),
  messageId: z.string().describe(T.fields.messageId),
  duplicate: z.boolean().describe(T.fields.duplicate),
  joined: z.boolean().describe(T.fields.joined),
  started: z.boolean().describe(T.fields.started),
});

export function registerCommentCompassSection(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_comment_compass_section',
    {
      title: T.title,
      description: T.description,
      inputSchema: commentCompassSectionInput,
      outputSchema: commentCompassSectionOutput,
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
        'hypha_comment_compass_section',
        async (caller) => {
          const r = await deps.features.commentCompassSection(
            {
              spaceSlug: args.spaceSlug,
              sectionKey: args.sectionKey,
              text: args.text,
            },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: compassWriteFailureText(r, 'comment'),
              outcome: r.code,
              audit: {
                action: 'comment' as const,
                ...(r.reason ? { reason: r.reason } : {}),
                ...(r.startedDiscussion
                  ? {
                      spaceId: r.startedDiscussion.spaceId,
                      sectionId: r.startedDiscussion.sectionId,
                      discussionStarted: true,
                    }
                  : {}),
              },
            };
          }
          const c = r.data;
          return {
            ok: true,
            audit: {
              action: 'comment',
              spaceId: c.spaceId,
              sectionId: c.sectionId,
              duplicate: c.duplicate,
              discussionStarted: c.started,
            },
            result: {
              spaceSlug: c.spaceSlug,
              sectionKey: c.sectionKey,
              url: deps.compassUrl(c.spaceSlug, c.sectionKey),
              messageId: c.messageId,
              duplicate: c.duplicate,
              joined: c.joined,
              started: c.started,
            },
          };
        },
        { write: true, timeoutText: ERRORS.compassCommentTimeout },
      ),
  );
}
