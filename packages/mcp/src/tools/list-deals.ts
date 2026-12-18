import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  DEAL_PRIORITIES,
  DEAL_STATUSES,
  dealItemSchema,
  presentDealItem,
} from '../presentation/pipeline';
import { decodeCursor, encodeCursor } from './cursor';
import { runTool } from './run-tool';
import { pipelineFailureText } from './write-errors';

const P = TOOLS.hypha_list_deals.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const MAX_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 20;

const slugOrList = z.union([
  z.string().min(1).max(64).regex(SLUG),
  z.array(z.string().min(1).max(64).regex(SLUG)).max(20),
]);

export const listDealsInput = z.object({
  spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
  q: z.string().max(200).optional().describe(P.q),
  track: slugOrList.optional().describe(P.track),
  stage: slugOrList.optional().describe(P.stage),
  status: z
    .union([z.enum(DEAL_STATUSES), z.array(z.enum(DEAL_STATUSES))])
    .optional()
    .describe(P.status),
  priority: z
    .union([z.enum(DEAL_PRIORITIES), z.array(z.enum(DEAL_PRIORITIES))])
    .optional()
    .describe(P.priority),
  region: z
    .union([
      z.string().min(1).max(80),
      z.array(z.string().min(1).max(80)).max(20),
    ])
    .optional()
    .describe(P.region),
  country: z
    .union([z.string().length(2), z.array(z.string().length(2)).max(50)])
    .optional()
    .describe(P.country),
  tag: z.string().min(1).max(50).optional().describe(P.tag),
  hasDeadline: z.boolean().optional().describe(P.hasDeadline),
  mine: z.boolean().optional().describe(P.mine),
  owner: z.string().min(1).max(120).optional().describe(P.owner),
  accountManager: z
    .string()
    .min(1)
    .max(120)
    .optional()
    .describe(P.accountManager),
  cursor: z.string().max(200).optional().describe(P.cursor),
  pageSize: z
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .optional()
    .describe(P.pageSize),
});

export const listDealsOutput = z.object({
  items: z.array(dealItemSchema),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
  showing: z.number(),
  total: z.number(),
  asOf: z.string(),
});

export function registerListDeals(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_list_deals',
    {
      title: TOOLS.hypha_list_deals.title,
      description: TOOLS.hypha_list_deals.description,
      inputSchema: listDealsInput,
      outputSchema: listDealsOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_list_deals', async (caller) => {
        const offset = decodeCursor(args.cursor);
        if (offset === null) {
          return {
            ok: false,
            text: ERRORS.invalidCursor,
            outcome: 'bad_input',
          };
        }
        const limit = args.pageSize ?? DEFAULT_PAGE_SIZE;
        const r = await deps.features.listDeals(
          {
            spaceSlug: args.spaceSlug,
            q: args.q,
            track: args.track,
            stage: args.stage,
            status: args.status,
            priority: args.priority,
            region: args.region,
            country: args.country,
            tag: args.tag,
            hasDeadline: args.hasDeadline,
            mine: args.mine,
            owner: args.owner,
            accountManager: args.accountManager,
            paging: { offset, limit },
          },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: pipelineFailureText(r), outcome: r.code };
        }
        const next = offset + r.data.items.length;
        const hasMore = next < r.data.total;
        return {
          ok: true,
          itemCount: r.data.items.length,
          result: {
            items: r.data.items.map((deal) =>
              presentDealItem(deal, deps.dealUrl(deal.spaceSlug, deal.dealId)),
            ),
            hasMore,
            nextCursor: hasMore ? encodeCursor(next) : null,
            showing: r.data.items.length,
            total: r.data.total,
            asOf: r.data.asOf,
          },
        };
      }),
  );
}
