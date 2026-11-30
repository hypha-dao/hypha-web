import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { userText } from '../presentation/user-text';
import { decodeMessageCursor, encodeMessageCursor } from './cursor';
import { runTool } from './run-tool';
import { discussionFailureText } from './write-errors';

const T = TOOLS.hypha_get_signal_discussion;
const P = T.params;

const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const MAX_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 20;
const TEXT_CAPS = { authorName: 200, text: 4000 } as const;

export const getSignalDiscussionInput = z.object({
  spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
  signalSlug: z.string().min(1).max(255).regex(SLUG).describe(P.signalSlug),
  cursor: z.string().max(500).optional().describe(P.cursor),
  pageSize: z
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .optional()
    .describe(P.pageSize),
});

export const getSignalDiscussionOutput = z.object({
  spaceSlug: z.string(),
  signalSlug: z.string(),
  url: z.string(),
  archived: z.boolean(),
  hasDiscussion: z.boolean().describe(T.fields.hasDiscussion),
  participant: z.boolean().describe(T.fields.participant),
  items: z
    .array(
      z.object({
        messageId: z.string().describe(T.fields.messageId),
        authorKind: z
          .enum(['person', 'hypha', 'unknown'])
          .describe(T.fields.authorKind),
        isMine: z.boolean().describe(T.fields.isMine),
        sentAt: z.string(),
        edited: z.boolean().describe(T.fields.edited),
        replyTo: z.string().nullable().describe(T.fields.replyTo),
        attachments: z
          .object({
            image: z.number(),
            video: z.number(),
            audio: z.number(),
            file: z.number(),
          })
          .describe(T.fields.attachments),
        userText: z
          .object({
            authorName: z.string().nullable(),
            text: z.string().nullable(),
            truncated: z.array(z.enum(['authorName', 'text'])),
          })
          .describe(T.fields.userText),
      }),
    )
    .describe(T.fields.items),
  nextCursor: z.string().nullable(),
  truncated: z.boolean().describe(T.fields.truncated),
  asOf: z.string(),
});

export function registerGetSignalDiscussion(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_get_signal_discussion',
    {
      title: T.title,
      description: T.description,
      inputSchema: getSignalDiscussionInput,
      outputSchema: getSignalDiscussionOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_get_signal_discussion', async (caller) => {
        const after = decodeMessageCursor(args.cursor);
        if (after === null) {
          return {
            ok: false,
            text: ERRORS.invalidCursor,
            outcome: 'bad_input',
          };
        }
        const r = await deps.features.getSignalDiscussion(
          {
            spaceSlug: args.spaceSlug,
            signalSlug: args.signalSlug,
            ...(after !== undefined ? { after } : {}),
            pageSize: args.pageSize ?? DEFAULT_PAGE_SIZE,
          },
          caller,
        );
        if (!r.ok) {
          return {
            ok: false,
            text:
              r.code === 'invalid_input' && r.field === 'cursor'
                ? ERRORS.invalidCursor
                : discussionFailureText(r),
            outcome: r.code,
          };
        }
        const d = r.data;
        return {
          ok: true,
          itemCount: d.items.length,
          // Field by field: whatever else the feature returns never reaches a client.
          result: {
            spaceSlug: d.spaceSlug,
            signalSlug: d.signalSlug,
            url: deps.signalUrl(d.spaceSlug, d.signalSlug),
            archived: d.archived,
            hasDiscussion: d.hasDiscussion,
            participant: d.participant,
            items: d.items.map((m) => ({
              messageId: m.id,
              authorKind: m.authorKind,
              isMine: m.isMine,
              sentAt: m.sentAt.toISOString(),
              edited: m.edited,
              replyTo: m.replyTo,
              attachments: {
                image: m.attachments.image,
                video: m.attachments.video,
                audio: m.attachments.audio,
                file: m.attachments.file,
              },
              userText: userText<'authorName' | 'text'>({
                authorName: { value: m.authorName, max: TEXT_CAPS.authorName },
                text: {
                  value: m.text,
                  max: TEXT_CAPS.text,
                  atWordBoundary: true,
                },
              }),
            })),
            nextCursor:
              d.nextAfter === null ? null : encodeMessageCursor(d.nextAfter),
            truncated: d.truncated,
            asOf: d.asOf,
          },
        };
      }),
  );
}
