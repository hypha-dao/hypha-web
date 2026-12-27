import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { userText } from '../presentation/user-text';
import { messagesChatUrl } from '../presentation/messages';
import {
  CHAT_ID_MAX,
  CHAT_MESSAGES_CURSOR_MAX,
  decodeChatId,
  decodeChatMessagesCursor,
  encodeChatId,
  encodeChatMessagesCursor,
} from './cursor';
import { runTool } from './run-tool';
import { messagesFailureText } from './write-errors';

const T = TOOLS.hypha_list_chat_messages;
const P = T.params;
const MAX_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 20;
const MAX_LOOKBACK_HOURS = 168;
const TEXT_CAPS = { authorName: 200, title: 200, text: 4000 } as const;

const INBOX_KIND = [
  'dm',
  'group',
  'space',
  'space-public',
  'signal',
  'pipeline',
  'quest',
  'proposal',
  'context',
  'ecosystem',
  'network',
] as const;

const INBOX_CONTEXT = [
  'all',
  'direct',
  'spaces',
  'ecosystem',
  'network',
] as const;

export const listChatMessagesInput = z
  .object({
    chatId: z.string().min(1).max(CHAT_ID_MAX).optional().describe(P.chatId),
    context: z.enum(INBOX_CONTEXT).optional().describe(P.context),
    kind: z.enum(INBOX_KIND).optional().describe(P.kind),
    since: z.string().datetime({ offset: true }).optional().describe(P.since),
    until: z.string().datetime({ offset: true }).optional().describe(P.until),
    lookbackHours: z
      .number()
      .int()
      .min(1)
      .max(MAX_LOOKBACK_HOURS)
      .optional()
      .describe(P.lookbackHours),
    cursor: z
      .string()
      .max(CHAT_MESSAGES_CURSOR_MAX)
      .optional()
      .describe(P.cursor),
    pageSize: z
      .number()
      .int()
      .min(1)
      .max(MAX_PAGE_SIZE)
      .optional()
      .describe(P.pageSize),
  })
  .strict();

export const listChatMessagesOutput = z.object({
  items: z.array(
    z.object({
      chatId: z.string().describe(T.fields.chatId),
      messageId: z.string().describe(T.fields.messageId),
      context: z
        .enum(['direct', 'spaces', 'ecosystem', 'network'])
        .describe(T.fields.context),
      kind: z.enum(INBOX_KIND).describe(T.fields.kind),
      url: z.string().describe(T.fields.url),
      spaceSlug: z.string().nullable().describe(T.fields.spaceSlug),
      authorKind: z
        .enum(['person', 'hypha', 'unknown'])
        .describe(T.fields.authorKind),
      isMine: z.boolean().describe(T.fields.isMine),
      sentAt: z.string(),
      edited: z.boolean().describe(T.fields.edited),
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
          title: z.string().nullable(),
          authorName: z.string().nullable(),
          text: z.string().nullable(),
          truncated: z.array(z.enum(['title', 'authorName', 'text'])),
        })
        .describe(T.fields.userText),
    }),
  ),
  nextCursor: z.string().nullable(),
  truncated: z.boolean().describe(T.fields.truncated),
  since: z.string().describe(T.fields.since),
  until: z.string().describe(T.fields.until),
  asOf: z.string(),
});

export function registerListChatMessages(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_list_chat_messages',
    {
      title: T.title,
      description: T.description,
      inputSchema: listChatMessagesInput,
      outputSchema: listChatMessagesOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_list_chat_messages', async (caller) => {
        const roomId = decodeChatId(args.chatId);
        if (roomId === null) {
          return {
            ok: false,
            text: ERRORS.invalidChatId,
            outcome: 'bad_input',
          };
        }
        const after = decodeChatMessagesCursor(args.cursor);
        if (after === null) {
          return {
            ok: false,
            text: ERRORS.invalidCursor,
            outcome: 'bad_input',
          };
        }
        let afterRoom: string | undefined;
        if (after) {
          const decoded = decodeChatId(after.chatId);
          if (!decoded) {
            return {
              ok: false,
              text: ERRORS.invalidCursor,
              outcome: 'bad_input',
            };
          }
          afterRoom = decoded;
        }
        const r = await deps.features.listChatMessages(
          {
            ...(roomId !== undefined ? { roomId } : {}),
            ...(args.kind !== undefined ? { kind: args.kind } : {}),
            ...(args.context !== undefined ? { context: args.context } : {}),
            ...(args.since !== undefined
              ? { since: new Date(args.since) }
              : {}),
            ...(args.until !== undefined
              ? { until: new Date(args.until) }
              : {}),
            ...(args.lookbackHours !== undefined
              ? { lookbackHours: args.lookbackHours }
              : {}),
            ...(after && afterRoom
              ? {
                  after: {
                    sentAtMs: after.sentAtMs,
                    messageId: after.messageId,
                    roomId: afterRoom,
                    sinceMs: after.sinceMs,
                    untilMs: after.untilMs,
                    perRoom: after.perRoom,
                  },
                }
              : {}),
            pageSize: args.pageSize ?? DEFAULT_PAGE_SIZE,
          },
          caller,
        );
        if (!r.ok) {
          return {
            ok: false,
            text: messagesFailureText(r),
            outcome: r.code,
          };
        }
        const d = r.data;
        return {
          ok: true,
          itemCount: d.items.length,
          result: {
            items: d.items.map((m) => ({
              chatId: encodeChatId(m.roomId),
              messageId: m.id,
              context: m.place.context,
              kind: m.kind,
              url: messagesChatUrl(
                deps,
                { roomId: m.roomId, kind: m.kind, place: m.place },
                m.id,
              ),
              spaceSlug: m.place.spaceSlug,
              authorKind: m.authorKind,
              isMine: m.isMine,
              sentAt: m.sentAt.toISOString(),
              edited: m.edited,
              attachments: {
                image: m.attachments.image,
                video: m.attachments.video,
                audio: m.attachments.audio,
                file: m.attachments.file,
              },
              userText: userText<'title' | 'authorName' | 'text'>({
                title: { value: m.title, max: TEXT_CAPS.title },
                authorName: { value: m.authorName, max: TEXT_CAPS.authorName },
                text: {
                  value: m.text,
                  max: TEXT_CAPS.text,
                  atWordBoundary: true,
                },
              }),
            })),
            nextCursor:
              d.nextAfter === null
                ? null
                : encodeChatMessagesCursor({
                    sentAtMs: d.nextAfter.sentAtMs,
                    messageId: d.nextAfter.messageId,
                    chatId: encodeChatId(d.nextAfter.roomId),
                    sinceMs: d.nextAfter.sinceMs,
                    untilMs: d.nextAfter.untilMs,
                    perRoom: d.nextAfter.perRoom,
                  }),
            truncated: d.truncated,
            since: d.since,
            until: d.until,
            asOf: d.asOf,
          },
        };
      }),
  );
}
