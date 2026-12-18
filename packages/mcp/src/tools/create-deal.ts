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

const T = TOOLS.hypha_create_deal;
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

export const createDealInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    title: z.string().trim().min(1).max(200).describe(P.title),
    track: z.string().min(1).max(64).regex(PIPELINE_SLUG).describe(P.track),
    stage: z.string().min(1).max(64).regex(PIPELINE_SLUG).describe(P.stage),
    status: z.enum(DEAL_STATUSES).optional().describe(P.status),
    priority: z.enum(DEAL_PRIORITIES).optional().describe(P.priority),
    value: z.number().min(0).optional().describe(P.value),
    currency: z.string().min(1).max(8).optional().describe(P.currency),
    country: z.string().length(2).optional().describe(P.country),
    region: z.string().min(1).max(80).optional().describe(P.region),
    contacts: z.array(contactInput).max(50).optional().describe(P.contacts),
    contactPerson: z.string().max(2000).optional().describe(P.contactPerson),
    teamMembers: z
      .array(z.string().min(1).max(120))
      .max(50)
      .optional()
      .describe(P.teamMembers),
    accountManager: z
      .string()
      .min(1)
      .max(120)
      .optional()
      .describe(P.accountManager),
    successRate: z
      .number()
      .int()
      .min(0)
      .max(100)
      .optional()
      .describe(P.successRate),
    nextAction: z.string().max(2000).optional().describe(P.nextAction),
    nextActionDate: z.string().max(10).optional().describe(P.nextActionDate),
    notes: z.string().max(20_000).optional().describe(P.notes),
    tags: z
      .array(z.string().min(1).max(50))
      .max(50)
      .optional()
      .describe(P.tags),
    blocked: z.boolean().optional().describe(P.blocked),
    blockerReason: z.string().max(2000).optional().describe(P.blockerReason),
    submissionDeadline: z
      .string()
      .max(10)
      .optional()
      .describe(P.submissionDeadline),
    fundingRateSme: z
      .number()
      .min(0)
      .max(100)
      .optional()
      .describe(P.fundingRateSme),
    maxProjectSize: z.number().min(0).optional().describe(P.maxProjectSize),
    expectedPartners: z
      .string()
      .max(2000)
      .optional()
      .describe(P.expectedPartners),
    isConsortiumLead: z.boolean().optional().describe(P.isConsortiumLead),
    eligibleCountries: z
      .array(z.string().length(2))
      .max(50)
      .optional()
      .describe(P.eligibleCountries),
    callReference: z.string().max(2000).optional().describe(P.callReference),
    programme: z.string().max(2000).optional().describe(P.programme),
    eligibilityNotes: z
      .string()
      .max(2000)
      .optional()
      .describe(P.eligibilityNotes),
    linkedinUrl: z.string().max(2000).optional().describe(P.linkedinUrl),
    contactUrl: z.string().max(2000).optional().describe(P.contactUrl),
  })
  .strict();

export const createDealOutput = dealDetailSchema;

export function registerCreateDeal(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_create_deal',
    {
      title: T.title,
      description: T.description,
      inputSchema: createDealInput,
      outputSchema: createDealOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(
        deps,
        'hypha_create_deal',
        async (caller) => {
          const r = await deps.features.createDeal(
            {
              spaceSlug: args.spaceSlug,
              title: args.title,
              track: args.track,
              stage: args.stage,
              status: args.status,
              priority: args.priority,
              value: args.value,
              currency: args.currency,
              country: args.country,
              region: args.region,
              contacts: args.contacts,
              contactPerson: args.contactPerson,
              teamMembers: args.teamMembers,
              accountManager: args.accountManager,
              successRate: args.successRate,
              nextAction: args.nextAction,
              nextActionDate: args.nextActionDate,
              notes: args.notes,
              tags: args.tags,
              blocked: args.blocked,
              blockerReason: args.blockerReason,
              submissionDeadline: args.submissionDeadline,
              fundingRateSme: args.fundingRateSme,
              maxProjectSize: args.maxProjectSize,
              expectedPartners: args.expectedPartners,
              isConsortiumLead: args.isConsortiumLead,
              eligibleCountries: args.eligibleCountries,
              callReference: args.callReference,
              programme: args.programme,
              eligibilityNotes: args.eligibilityNotes,
              linkedinUrl: args.linkedinUrl,
              contactUrl: args.contactUrl,
            },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: pipelineFailureText(r, 'create'),
              outcome: r.code,
            };
          }
          return {
            ok: true,
            audit: {
              action: 'create',
              spaceId: r.data.spaceId,
              dealId: r.data.dealId,
            },
            result: presentDealDetail(
              r.data,
              deps.dealUrl(r.data.spaceSlug, r.data.dealId),
            ),
          };
        },
        { write: true, timeoutText: ERRORS.pipelineCreateTimeout },
      ),
  );
}
