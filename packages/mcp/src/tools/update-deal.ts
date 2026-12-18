import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  DEAL_PRIORITIES,
  DEAL_STATUSES,
  dealDetailSchema,
  presentDealDetail,
} from '../presentation/pipeline';
import { runTool } from './run-tool';
import { pipelineFailureText } from './write-errors';

const T = TOOLS.hypha_update_deal;
const P = T.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const PIPELINE_SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

const contactInput = z.object({
  firstName: z.string().max(100).optional(),
  lastName: z.string().max(100).optional(),
  role: z.string().max(100).optional(),
  dept: z.string().max(100).optional(),
  email: z.string().max(200).optional(),
  mobile: z.string().max(40).optional(),
  linkedin: z.string().max(500).optional(),
  isPrimary: z.boolean().optional(),
  contactType: z.string().max(50).optional(),
});

export const updateDealInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    dealId: z.number().int().positive().describe(P.dealId),
    title: z.string().trim().min(1).max(200).optional().describe(P.title),
    track: z
      .string()
      .min(1)
      .max(64)
      .regex(PIPELINE_SLUG)
      .optional()
      .describe(P.track),
    stage: z
      .string()
      .min(1)
      .max(64)
      .regex(PIPELINE_SLUG)
      .optional()
      .describe(P.stage),
    status: z.enum(DEAL_STATUSES).optional().describe(P.status),
    priority: z.enum(DEAL_PRIORITIES).optional().describe(P.priority),
    value: z.number().min(0).optional().describe(P.value),
    currency: z.string().min(1).max(8).optional().describe(P.currency),
    country: z.string().length(2).nullable().optional().describe(P.country),
    region: z.string().min(1).max(80).optional().describe(P.region),
    contacts: z.array(contactInput).max(50).optional().describe(P.contacts),
    contactPerson: z
      .string()
      .max(2000)
      .nullable()
      .optional()
      .describe(P.contactPerson),
    teamMembers: z
      .array(z.string().min(1).max(120))
      .max(50)
      .optional()
      .describe(P.teamMembers),
    accountManager: z
      .string()
      .min(1)
      .max(120)
      .nullable()
      .optional()
      .describe(P.accountManager),
    owner: z.string().min(1).max(120).optional().describe(P.owner),
    successRate: z
      .number()
      .int()
      .min(0)
      .max(100)
      .nullable()
      .optional()
      .describe(P.successRate),
    nextAction: z
      .string()
      .max(2000)
      .nullable()
      .optional()
      .describe(P.nextAction),
    nextActionDate: z
      .string()
      .max(10)
      .nullable()
      .optional()
      .describe(P.nextActionDate),
    notes: z.string().max(20_000).nullable().optional().describe(P.notes),
    tags: z
      .array(z.string().min(1).max(50))
      .max(50)
      .optional()
      .describe(P.tags),
    blocked: z.boolean().optional().describe(P.blocked),
    blockerReason: z
      .string()
      .max(2000)
      .nullable()
      .optional()
      .describe(P.blockerReason),
    submissionDeadline: z
      .string()
      .max(10)
      .nullable()
      .optional()
      .describe(P.submissionDeadline),
    fundingRateSme: z
      .number()
      .min(0)
      .max(100)
      .nullable()
      .optional()
      .describe(P.fundingRateSme),
    maxProjectSize: z
      .number()
      .min(0)
      .nullable()
      .optional()
      .describe(P.maxProjectSize),
    expectedPartners: z
      .string()
      .max(2000)
      .nullable()
      .optional()
      .describe(P.expectedPartners),
    isConsortiumLead: z
      .boolean()
      .nullable()
      .optional()
      .describe(P.isConsortiumLead),
    eligibleCountries: z
      .array(z.string().length(2))
      .max(50)
      .optional()
      .describe(P.eligibleCountries),
    callReference: z
      .string()
      .max(2000)
      .nullable()
      .optional()
      .describe(P.callReference),
    programme: z.string().max(2000).nullable().optional().describe(P.programme),
    eligibilityNotes: z
      .string()
      .max(2000)
      .nullable()
      .optional()
      .describe(P.eligibilityNotes),
    linkedinUrl: z
      .string()
      .max(2000)
      .nullable()
      .optional()
      .describe(P.linkedinUrl),
    contactUrl: z
      .string()
      .max(2000)
      .nullable()
      .optional()
      .describe(P.contactUrl),
  })
  .strict();

export const updateDealOutput = dealDetailSchema.extend({
  fields: z.array(z.string()),
});

export function registerUpdateDeal(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_update_deal',
    {
      title: T.title,
      description: T.description,
      inputSchema: updateDealInput,
      outputSchema: updateDealOutput,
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
        'hypha_update_deal',
        async (caller) => {
          const { spaceSlug, dealId, ...fields } = args;
          const r = await deps.features.updateDeal(
            { spaceSlug, dealId, ...fields },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: pipelineFailureText(r, 'update'),
              outcome: r.code,
            };
          }
          return {
            ok: true,
            audit: {
              action: 'update',
              spaceId: r.data.spaceId,
              dealId: r.data.dealId,
              fields: r.data.fields,
            },
            result: {
              ...presentDealDetail(
                r.data,
                deps.dealUrl(r.data.spaceSlug, r.data.dealId),
              ),
              fields: r.data.fields,
            },
          };
        },
        { write: true, timeoutText: ERRORS.pipelineUpdateTimeout },
      ),
  );
}
