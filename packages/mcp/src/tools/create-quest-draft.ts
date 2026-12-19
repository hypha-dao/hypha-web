import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { runTool } from './run-tool';
import { questWriteFailureText } from './write-errors';
import {
  BOARD_SLUG,
  ISO_DATE,
  SLUG,
  deliverableItem,
  draftMemberItem,
  draftMilestoneItem,
  rewardItem,
  scopeList,
} from './draft-fields';

const T = TOOLS.hypha_create_quest_draft;
const P = T.params;

/** The same limits as the feature function (the app's own field limits). */
export const createQuestDraftInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    title: z.string().trim().min(1).max(200).describe(P.title),
    goal: z.string().trim().min(1).max(20_000).describe(P.goal),
    scopeIn: scopeList.optional().describe(P.scopeIn),
    scopeOut: scopeList.optional().describe(P.scopeOut),
    successCriteria: z
      .string()
      .trim()
      .max(20_000)
      .optional()
      .describe(P.successCriteria),
    milestones: z
      .array(draftMilestoneItem)
      .max(30)
      .optional()
      .describe(P.milestones),
    rewards: z.array(rewardItem).max(12).optional().describe(P.rewards),
    targetDate: z
      .string()
      .trim()
      .regex(ISO_DATE)
      .optional()
      .describe(P.targetDate),
    board: z
      .string()
      .min(1)
      .max(64)
      .regex(BOARD_SLUG)
      .optional()
      .describe(P.board),
    lead: z.string().trim().min(1).max(120).optional().describe(P.lead),
    members: z.array(draftMemberItem).max(50).optional().describe(P.members),
    deliverables: z
      .array(deliverableItem)
      .max(40)
      .optional()
      .describe(P.deliverables),
  })
  .strict();

/** The draft's id and its page; nothing of the content is echoed back. */
export const createQuestDraftOutput = z.object({
  id: z.number().describe(T.fields.id),
  url: z.string().describe(T.fields.url),
  spaceSlug: z.string(),
  duplicate: z.boolean().describe(T.fields.duplicate),
});

export function registerCreateQuestDraft(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_create_quest_draft',
    {
      title: T.title,
      description: T.description,
      inputSchema: createQuestDraftInput,
      outputSchema: createQuestDraftOutput,
      annotations: {
        readOnlyHint: false,
        // It adds a space-visible draft; nothing existing is changed or removed.
        destructiveHint: false,
        // The same arguments within the duplicate window return the same draft, but not after it.
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(
        deps,
        'hypha_create_quest_draft',
        async (caller) => {
          const r = await deps.features.createQuestDraft(
            {
              spaceSlug: args.spaceSlug,
              title: args.title,
              goal: args.goal,
              scopeIn: args.scopeIn,
              scopeOut: args.scopeOut,
              successCriteria: args.successCriteria,
              milestones: args.milestones,
              rewards: args.rewards,
              targetDate: args.targetDate,
              board: args.board,
              lead: args.lead,
              members: args.members,
              deliverables: args.deliverables,
            },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: questWriteFailureText(r, 'draft'),
              outcome: r.code,
            };
          }
          const d = r.data;
          return {
            ok: true,
            audit: {
              action: 'draft',
              spaceId: d.spaceId,
              draftId: d.id,
              duplicate: d.duplicate,
            },
            result: {
              id: d.id,
              url: deps.questDraftUrl(d.spaceSlug, d.id),
              spaceSlug: d.spaceSlug,
              duplicate: d.duplicate,
            },
          };
        },
        { write: true, timeoutText: ERRORS.questDraftTimeout },
      ),
  );
}
