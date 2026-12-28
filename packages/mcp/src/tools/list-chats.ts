import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { userText } from '../presentation/user-text';
import { messagesChatUrl } from '../presentation/messages';
import { decodeCursor, encodeChatId, encodeCursor } from './cursor';
import { runTool } from './run-tool';
import { messagesFailureText } from './write-errors';

const T = TOOLS.hypha_list_chats;
const P = T.params;
const MAX_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 20;
const TEXT_CAPS = { name: 120, handle: 60, title: 200 } as const;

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

export const listChatsInput = z
  .object({
    context: z.enum(INBOX_CONTEXT).optional().describe(P.context),
    kind: z.enum(INBOX_KIND).optional().describe(P.kind),
    cursor: z.string().max(200).optional().describe(P.cursor),
    pageSize: z
      .number()
      .int()
      .min(1)
      .max(MAX_PAGE_SIZE)
      .optional()
      .describe(P.pageSize),
  })
  .strict();

const personItem = z.object({
  url: z.string().nullable().describe(T.fields.personUrl),
  isMe: z.boolean().describe(T.fields.isMe),
  userText: z
    .object({
      name: z.string().nullable(),
      handle: z.string().nullable(),
      truncated: z.array(z.enum(['name', 'handle'])),
    })
    .describe(T.fields.personText),
});

export const listChatsOutput = z.object({
  items: z.array(
    z.object({
      chatId: z.string().describe(T.fields.chatId),
      context: z
        .enum(['direct', 'spaces', 'ecosystem', 'network'])
        .describe(T.fields.context),
      kind: z.enum(INBOX_KIND).describe(T.fields.kind),
      url: z.string().describe(T.fields.url),
      spaceSlug: z.string().nullable().describe(T.fields.spaceSlug),
      memberCount: z.number().describe(T.fields.memberCount),
      people: z.array(personItem).describe(T.fields.people),
      userText: z
        .object({
          title: z.string().nullable(),
          truncated: z.array(z.enum(['title'])),
        })
        .describe(T.fields.titleText),
    }),
  ),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
  showing: z.number(),
  total: z.number(),
  truncated: z.boolean().describe(T.fields.truncated),
  asOf: z.string(),
});

export function registerListChats(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_list_chats',
    {
      title: T.title,
      description: T.description,
      inputSchema: listChatsInput,
      outputSchema: listChatsOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_list_chats', async (caller) => {
        const offset = decodeCursor(args.cursor);
        if (offset === null) {
          return {
            ok: false,
            text: ERRORS.invalidCursor,
            outcome: 'bad_input',
          };
        }
        const pageSize = args.pageSize ?? DEFAULT_PAGE_SIZE;
        const r = await deps.features.listChats(
          {
            ...(args.kind !== undefined ? { kind: args.kind } : {}),
            ...(args.context !== undefined ? { context: args.context } : {}),
            paging: { offset, limit: pageSize },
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
        const items = d.items.map((chat) => ({
          chatId: encodeChatId(chat.roomId),
          context: chat.place.context,
          kind: chat.kind,
          url: messagesChatUrl(deps, chat),
          spaceSlug: chat.place.spaceSlug,
          memberCount: chat.memberCount,
          people: chat.people.map((person) => ({
            url: person.handle ? deps.personUrl(person.handle) : null,
            isMe: person.isMe,
            userText: userText<'name' | 'handle'>({
              name: { value: person.name, max: TEXT_CAPS.name },
              handle: { value: person.handle, max: TEXT_CAPS.handle },
            }),
          })),
          userText: userText<'title'>({
            title: { value: chat.title, max: TEXT_CAPS.title },
          }),
        }));
        const hasMore = offset + pageSize < d.total;
        return {
          ok: true,
          itemCount: items.length,
          result: {
            items,
            hasMore,
            nextCursor: hasMore ? encodeCursor(offset + pageSize) : null,
            showing: items.length,
            total: d.total,
            truncated: d.truncated,
            asOf: d.asOf,
          },
        };
      }),
  );
}
