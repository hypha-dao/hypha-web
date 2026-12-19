import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { runTool } from './run-tool';
import { questWriteFailureText } from './write-errors';

const T = TOOLS.hypha_update_quest;
const P = T.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const BOARD_SLUG = /^[a-z0-9_]+$/;
const SCOPE_TEXT_LIMIT = 20_000;
const scopeList = z
  .array(z.string().trim().min(1).max(1000))
  .max(50)
  .refine(
    (items) =>
      items.map((item) => `- ${item}`).join('\n').length <= SCOPE_TEXT_LIMIT,
  );

const QUEST_PATCH_STATUSES = [
  'active',
  'paused',
  'completed',
  'archived',
] as const;
const QUEST_MILESTONE_STATUSES = [
  'not_started',
  'in_progress',
  'done',
] as const;
const QUEST_HEALTH_STATES = ['on_track', 'at_risk', 'off_track'] as const;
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
  'status',
  'health',
  'milestones',
  'members',
  'deliverables',
  'settings',
] as const;

export const updateQuestInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    questSlug: z.string().min(1).max(200).regex(SLUG).describe(P.questSlug),
    title: z.string().trim().min(1).max(160).optional().describe(P.title),
    goal: z.string().max(20_000).optional().describe(P.goal),
    scopeIn: scopeList.optional().describe(P.scopeIn),
    scopeOut: scopeList.optional().describe(P.scopeOut),
    successCriteria: z
      .string()
      .max(20_000)
      .optional()
      .describe(P.successCriteria),
    rewards: z
      .array(
        z
          .object({
            amount: z
              .string()
              .trim()
              .max(40)
              .regex(/^\d+(\.\d+)?$/),
            token: z
              .string()
              .trim()
              .min(1)
              .max(24)
              .regex(/^[A-Za-z0-9._$-]+$/),
          })
          .strict(),
      )
      .max(12)
      .optional()
      .describe(P.rewards),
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
    lead: z.string().trim().min(1).max(120).optional().describe(P.lead),
    status: z.enum(QUEST_PATCH_STATUSES).optional().describe(P.status),
    healthState: z.enum(QUEST_HEALTH_STATES).optional().describe(P.healthState),
    healthMarker: z
      .number()
      .int()
      .min(0)
      .max(100)
      .optional()
      .describe(P.healthMarker),
    healthSummary: z.string().max(4000).optional().describe(P.healthSummary),
    milestones: z
      .array(
        z
          .object({
            order: z.number().int().positive().optional(),
            name: z.string().trim().min(1).max(160),
            description: z.string().trim().max(10_000).optional(),
            dueDate: z.string().trim().regex(ISO_DATE).nullable().optional(),
            status: z.enum(QUEST_MILESTONE_STATUSES).optional(),
            owner: z.string().trim().min(1).max(120).nullable().optional(),
          })
          .strict(),
      )
      .max(30)
      .optional()
      .describe(P.milestones),
    members: z
      .array(
        z
          .object({
            handle: z.string().trim().min(1).max(120),
            roleLabel: z.string().trim().max(80).nullable().optional(),
            responsibilities: z
              .array(z.string().trim().min(1).max(800))
              .max(25)
              .optional(),
          })
          .strict(),
      )
      .max(50)
      .optional()
      .describe(P.members),
    deliverables: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(200),
            url: z
              .string()
              .trim()
              .max(1000)
              .regex(/^https?:\/\//i)
              .nullable()
              .optional(),
            note: z.string().trim().max(1000).nullable().optional(),
          })
          .strict(),
      )
      .max(40)
      .optional()
      .describe(P.deliverables),
    stewardHealthSummaries: z
      .boolean()
      .optional()
      .describe(P.stewardHealthSummaries),
    memberUpdateAlerts: z.boolean().optional().describe(P.memberUpdateAlerts),
    deliverablesEnabled: z.boolean().optional().describe(P.deliverablesEnabled),
  })
  .strict();

export const updateQuestOutput = z.object({
  spaceSlug: z.string(),
  questSlug: z.string(),
  url: z.string().describe(T.fields.url),
  status: z.string().describe(T.fields.status),
  updatedAt: z.string().describe(T.fields.updatedAt),
  changed: z.array(z.enum(CHANGED)).describe(T.fields.changed),
});

export function registerUpdateQuest(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_update_quest',
    {
      title: T.title,
      description: T.description,
      inputSchema: updateQuestInput,
      outputSchema: updateQuestOutput,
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
        'hypha_update_quest',
        async (caller) => {
          const r = await deps.features.updateQuest(
            {
              spaceSlug: args.spaceSlug,
              questSlug: args.questSlug,
              title: args.title,
              goal: args.goal,
              scopeIn: args.scopeIn,
              scopeOut: args.scopeOut,
              successCriteria: args.successCriteria,
              rewards: args.rewards,
              targetDate: args.targetDate,
              board: args.board,
              lead: args.lead,
              status: args.status,
              healthState: args.healthState,
              healthMarker: args.healthMarker,
              healthSummary: args.healthSummary,
              milestones: args.milestones,
              members: args.members,
              deliverables: args.deliverables,
              stewardHealthSummaries: args.stewardHealthSummaries,
              memberUpdateAlerts: args.memberUpdateAlerts,
              deliverablesEnabled: args.deliverablesEnabled,
            },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: questWriteFailureText(r, 'quest'),
              outcome: r.code,
            };
          }
          return {
            ok: true,
            audit: {
              action: 'update',
              spaceId: r.data.spaceId,
              questId: r.data.questId,
              fields: r.data.changed,
              changed: r.data.changed.length > 0,
            },
            result: {
              spaceSlug: r.data.spaceSlug,
              questSlug: r.data.questSlug,
              url: deps.questUrl(r.data.spaceSlug, r.data.questSlug),
              status: r.data.status,
              updatedAt: r.data.updatedAt,
              changed: r.data.changed,
            },
          };
        },
        { write: true, timeoutText: ERRORS.questEditTimeout },
      ),
  );
}
