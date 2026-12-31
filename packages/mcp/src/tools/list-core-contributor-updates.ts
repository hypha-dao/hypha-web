import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  coreContributorUpdateItemSchema,
  presentCoreContributorUpdate,
} from '../presentation/core-contributors';
import { decodeCursor, encodeCursor } from './cursor';
import { failureText, runTool } from './run-tool';

const T = TOOLS.hypha_list_core_contributor_updates;
const P = T.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const MAX_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 20;

export const listCoreContributorUpdatesInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    handle: z.string().min(1).max(120).regex(SLUG).describe(P.handle),
    since: z.string().datetime({ offset: true }).optional().describe(P.since),
    until: z.string().datetime({ offset: true }).optional().describe(P.until),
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

export const listCoreContributorUpdatesOutput = z.object({
  spaceSlug: z.string(),
  handle: z.string(),
  url: z.string().describe(T.fields.url),
  items: z.array(coreContributorUpdateItemSchema),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
  showing: z.number(),
  total: z.number(),
  asOf: z.string(),
});

export function registerListCoreContributorUpdates(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_list_core_contributor_updates',
    {
      title: T.title,
      description: T.description,
      inputSchema: listCoreContributorUpdatesInput,
      outputSchema: listCoreContributorUpdatesOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_list_core_contributor_updates', async (caller) => {
        const offset = decodeCursor(args.cursor);
        if (offset === null) {
          return {
            ok: false,
            text: ERRORS.invalidCursor,
            outcome: 'bad_input',
          };
        }
        const pageSize = args.pageSize ?? DEFAULT_PAGE_SIZE;
        const r = await deps.features.listCoreContributorUpdates(
          {
            spaceSlug: args.spaceSlug,
            handle: args.handle,
            ...(args.since !== undefined
              ? { since: new Date(args.since) }
              : {}),
            ...(args.until !== undefined
              ? { until: new Date(args.until) }
              : {}),
            paging: { offset, limit: pageSize },
          },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: failureText(r), outcome: r.code };
        }
        const items = r.data.items.map(presentCoreContributorUpdate);
        const hasMore = offset + pageSize < r.data.total;
        return {
          ok: true,
          itemCount: items.length,
          result: {
            spaceSlug: r.data.spaceSlug,
            handle: r.data.handle,
            url: deps.coreContributorUrl(r.data.spaceSlug, r.data.handle),
            items,
            hasMore,
            nextCursor: hasMore ? encodeCursor(offset + pageSize) : null,
            showing: items.length,
            total: r.data.total,
            asOf: r.data.asOf,
          },
        };
      }),
  );
}
