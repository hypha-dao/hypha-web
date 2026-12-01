import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { userText } from '../presentation/user-text';
import { decodeCursor, encodeCursor } from './cursor';
import { failureText, runTool } from './run-tool';

const T = TOOLS.hypha_list_members;
const P = T.params;
const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 50;

/** Caps for the user-written text of an entry (Hypha's own limits are lower). */
const TEXT_CAPS = { name: 120, handle: 60, title: 200 } as const;

export const listMembersInput = z
  .object({
    spaceSlug: z
      .string()
      .min(1)
      .max(120)
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
      .describe(P.spaceSlug),
    query: z.string().trim().min(1).max(100).optional().describe(P.query),
    only: z.enum(['members', 'delegates']).optional().describe(P.only),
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
  kind: z.literal('person'),
  url: z.string().nullable().describe(T.fields.personUrl),
  isMember: z.boolean(),
  isDelegate: z.boolean(),
  isMe: z.boolean().describe(T.fields.isMe),
  userText: z
    .object({
      name: z.string().nullable(),
      handle: z.string().nullable(),
      truncated: z.array(z.enum(['name', 'handle'])),
    })
    .describe(T.fields.personText),
});

const spaceItem = z.object({
  kind: z.literal('space'),
  spaceSlug: z.string(),
  url: z.string(),
  isMember: z.boolean(),
  isDelegate: z.boolean(),
  userText: z.object({
    title: z.string().nullable(),
    truncated: z.array(z.enum(['title'])),
  }),
});

export const listMembersOutput = z.object({
  spaceSlug: z.string(),
  items: z.array(z.discriminatedUnion('kind', [personItem, spaceItem])),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
  showing: z.number(),
  total: z.number().describe(T.fields.total),
  counts: z
    .object({
      members: z.number(),
      delegates: z.number(),
      withoutProfile: z.number(),
      hiddenSpaces: z.number(),
    })
    .describe(T.fields.counts),
  delegatesComplete: z.boolean().describe(T.fields.delegatesComplete),
  asOf: z.string(),
});

export function registerListMembers(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_list_members',
    {
      title: T.title,
      description: T.description,
      inputSchema: listMembersInput,
      outputSchema: listMembersOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_list_members', async (caller) => {
        const offset = decodeCursor(args.cursor);
        if (offset === null) {
          return {
            ok: false,
            text: ERRORS.invalidCursor,
            outcome: 'bad_input',
          };
        }
        const pageSize = args.pageSize ?? DEFAULT_PAGE_SIZE;
        const r = await deps.features.listMembers(
          {
            spaceSlug: args.spaceSlug,
            ...(args.query !== undefined ? { query: args.query } : {}),
            ...(args.only !== undefined ? { only: args.only } : {}),
            paging: { offset, limit: pageSize },
          },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: failureText(r), outcome: r.code };
        }
        const d = r.data;
        // Field by field: whatever else the feature returns never reaches a client.
        const items = d.items.map((item) =>
          item.kind === 'person'
            ? {
                kind: 'person' as const,
                url: item.handle ? deps.personUrl(item.handle) : null,
                isMember: item.isMember,
                isDelegate: item.isDelegate,
                isMe: item.isMe,
                userText: userText<'name' | 'handle'>({
                  name: { value: item.name, max: TEXT_CAPS.name },
                  handle: { value: item.handle, max: TEXT_CAPS.handle },
                }),
              }
            : {
                kind: 'space' as const,
                spaceSlug: item.slug,
                url: deps.spaceUrl(item.slug),
                isMember: item.isMember,
                isDelegate: item.isDelegate,
                userText: userText<'title'>({
                  title: { value: item.title, max: TEXT_CAPS.title },
                }),
              },
        );
        const hasMore = offset + pageSize < d.total;
        return {
          ok: true,
          itemCount: items.length,
          result: {
            spaceSlug: d.spaceSlug,
            items,
            hasMore,
            nextCursor: hasMore ? encodeCursor(offset + pageSize) : null,
            showing: items.length,
            total: d.total,
            counts: {
              members: d.counts.members,
              delegates: d.counts.delegates,
              withoutProfile: d.counts.withoutProfile,
              hiddenSpaces: d.counts.hiddenSpaces,
            },
            delegatesComplete: d.delegatesComplete,
            asOf: d.asOf,
          },
        };
      }),
  );
}
