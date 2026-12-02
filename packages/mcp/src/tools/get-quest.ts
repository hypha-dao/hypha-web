import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { presentQuestDetail, questDetailSchema } from '../presentation/quests';
import { decodeCursor, encodeCursor } from './cursor';
import { failureText, runTool } from './run-tool';

const P = TOOLS.hypha_get_quest.params;
const MAX_UPDATES_PAGE_SIZE = 50;
const DEFAULT_UPDATES_PAGE_SIZE = 10;

export const getQuestInput = z.object({
  spaceSlug: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
    .describe(P.spaceSlug),
  questSlug: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
    .describe(P.questSlug),
  includeProposalStatus: z
    .boolean()
    .optional()
    .describe(P.includeProposalStatus),
  updatesCursor: z.string().max(200).optional().describe(P.updatesCursor),
  updatesPageSize: z
    .number()
    .int()
    .min(1)
    .max(MAX_UPDATES_PAGE_SIZE)
    .optional()
    .describe(P.updatesPageSize),
});

export function registerGetQuest(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_get_quest',
    {
      title: TOOLS.hypha_get_quest.title,
      description: TOOLS.hypha_get_quest.description,
      inputSchema: getQuestInput,
      outputSchema: questDetailSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_get_quest', async (caller) => {
        const offset = decodeCursor(args.updatesCursor);
        if (offset === null) {
          return {
            ok: false,
            text: ERRORS.invalidCursor,
            outcome: 'bad_input',
          };
        }
        const limit = args.updatesPageSize ?? DEFAULT_UPDATES_PAGE_SIZE;
        const r = await deps.features.getQuest(
          {
            spaceSlug: args.spaceSlug,
            questSlug: args.questSlug,
            includeProposalStatus: args.includeProposalStatus ?? false,
            updates: { offset, limit },
          },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: failureText(r), outcome: r.code };
        }
        return {
          ok: true,
          itemCount: 1,
          result: presentQuestDetail(r.data, {
            url: deps.questUrl(args.spaceSlug, r.data.slug),
            proposalUrl: (slug) => deps.proposalUrl(args.spaceSlug, slug),
            updates: { offset, limit, nextCursor: encodeCursor },
          }),
        };
      }),
  );
}
