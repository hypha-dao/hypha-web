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

const T = TOOLS.hypha_update_quest_draft;
const P = T.params;
const CHANGED = [
  'title',
  'goal',
  'scopeIn',
  'scopeOut',
  'successCriteria',
  'rewards',
  'targetDate',
  'board',
  'lead',
  'milestones',
  'members',
  'deliverables',
] as const;

export const updateQuestDraftInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    draftId: z.number().int().positive().describe(P.draftId),
    title: z.string().trim().min(1).max(200).optional().describe(P.title),
    goal: z.string().trim().min(1).max(20_000).optional().describe(P.goal),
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
      .nullable()
      .optional()
      .describe(P.targetDate),
    board: z
      .string()
      .min(1)
      .max(64)
      .regex(BOARD_SLUG)
      .nullable()
      .optional()
      .describe(P.board),
    lead: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .nullable()
      .optional()
      .describe(P.lead),
    members: z.array(draftMemberItem).max(50).optional().describe(P.members),
    deliverables: z
      .array(deliverableItem)
      .max(40)
      .optional()
      .describe(P.deliverables),
  })
  .strict();

export const updateQuestDraftOutput = z.object({
  spaceSlug: z.string(),
  draftId: z.number(),
  url: z.string().describe(T.fields.url),
  updatedAt: z.string().describe(T.fields.updatedAt),
  changed: z.array(z.enum(CHANGED)).describe(T.fields.changed),
});

export function registerUpdateQuestDraft(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_update_quest_draft',
    {
      title: T.title,
      description: T.description,
      inputSchema: updateQuestDraftInput,
      outputSchema: updateQuestDraftOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(
        deps,
        'hypha_update_quest_draft',
        async (caller) => {
          const r = await deps.features.updateQuestDraft(
            {
              spaceSlug: args.spaceSlug,
              draftId: args.draftId,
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
          return {
            ok: true,
            audit: {
              action: 'update',
              spaceId: r.data.spaceId,
              draftId: r.data.draftId,
              fields: r.data.changed,
              changed: r.data.changed.length > 0,
            },
            result: {
              spaceSlug: r.data.spaceSlug,
              draftId: r.data.draftId,
              url: deps.questDraftUrl(r.data.spaceSlug, r.data.draftId),
              updatedAt: r.data.updatedAt,
              changed: r.data.changed,
            },
          };
        },
        { write: true, timeoutText: ERRORS.questDraftEditTimeout },
      ),
  );
}
