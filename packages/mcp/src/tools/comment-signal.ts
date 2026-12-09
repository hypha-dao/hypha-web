import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { SIGNAL_TEXT_CAPS } from '../presentation/signals';
import { sanitiseUserText } from '../sanitiser';
import { runTool } from './run-tool';
import { discussionFailureText } from './write-errors';

const T = TOOLS.hypha_comment_signal;
const P = T.params;

const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** The same limits as the feature function. */
export const commentSignalInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    signalSlug: z.string().min(1).max(255).regex(SLUG).describe(P.signalSlug),
    text: z.string().trim().min(1).max(4000).describe(P.text),
    replyTo: z.string().trim().min(1).max(255).optional().describe(P.replyTo),
    mention: z
      .array(
        z
          .string()
          .min(1)
          .max(120)
          // A profile slug is the nickname lowercased, with no character rule of its own: any text
          // without whitespace or control characters. The space roster is the real check.
          .regex(/^[^\s\p{C}]+$/u),
      )
      .max(10)
      .optional()
      .describe(P.mention),
  })
  .strict();

export const commentSignalOutput = z.object({
  spaceSlug: z.string(),
  signalSlug: z.string(),
  url: z.string(),
  messageId: z.string().describe(T.fields.messageId),
  duplicate: z.boolean().describe(T.fields.duplicate),
  joined: z.boolean().describe(T.fields.joined),
  started: z.boolean().describe(T.fields.started),
  mentioned: z.array(z.string()).optional().describe(T.fields.mentioned),
  notMentioned: z
    .array(
      z.object({
        name: z.string(),
        reason: z.enum([
          'no_chat_account',
          'not_added',
          'pending',
          'discussion_not_ready',
          'not_connected',
          'already_created',
        ]),
      }),
    )
    .optional()
    .describe(T.fields.notMentioned),
});

export function registerCommentSignal(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_comment_signal',
    {
      title: T.title,
      description: T.description,
      inputSchema: commentSignalInput,
      outputSchema: commentSignalOutput,
      annotations: {
        readOnlyHint: false,
        // It adds a message; nothing existing is changed or removed.
        destructiveHint: false,
        // The same text again later is a second message.
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(
        deps,
        'hypha_comment_signal',
        async (caller) => {
          const r = await deps.features.commentSignal(
            {
              spaceSlug: args.spaceSlug,
              signalSlug: args.signalSlug,
              text: args.text,
              ...(args.replyTo !== undefined ? { replyTo: args.replyTo } : {}),
              ...(args.mention !== undefined ? { mention: args.mention } : {}),
            },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: discussionFailureText(r),
              outcome: r.code,
              // The audit line says why (a fixed word) and, when the comment failed after it
              // started the discussion, that the discussion is there.
              audit: {
                action: 'comment' as const,
                ...(r.reason ? { reason: r.reason } : {}),
                ...(r.startedDiscussion
                  ? {
                      spaceId: r.startedDiscussion.spaceId,
                      signalId: r.startedDiscussion.signalId,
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
              signalId: c.signalId,
              duplicate: c.duplicate,
              discussionStarted: c.started,
              ...(c.mention
                ? {
                    mentioned: c.mention.mentioned.length,
                    notMentioned: c.mention.notMentioned.length,
                  }
                : {}),
            },
            result: {
              spaceSlug: c.spaceSlug,
              signalSlug: c.signalSlug,
              url: deps.signalUrl(c.spaceSlug, c.signalSlug),
              messageId: c.messageId,
              duplicate: c.duplicate,
              joined: c.joined,
              started: c.started,
              ...(c.mention
                ? {
                    mentioned: c.mention.mentioned.map(
                      (n) => sanitiseUserText(n, SIGNAL_TEXT_CAPS.title).text,
                    ),
                    notMentioned: c.mention.notMentioned.map((n) => ({
                      name: sanitiseUserText(n.name, SIGNAL_TEXT_CAPS.title)
                        .text,
                      reason: n.reason,
                    })),
                  }
                : {}),
            },
          };
        },
        { write: true, timeoutText: ERRORS.discussion.send_unknown },
      ),
  );
}
