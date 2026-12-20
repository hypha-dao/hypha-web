import { z } from 'zod';
import { DEAL_PRIORITIES, DEAL_STATUSES } from '../pipeline/constants';
import { DEAL_NOTE_MARKDOWN_MAX } from '../pipeline/deal-note';

export const PIPELINE_SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export const pipelineSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(PIPELINE_SLUG);

const optionalDateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
  .optional()
  .nullable()
  .or(z.literal(''))
  .transform((v) => (v === undefined ? undefined : v ? v : null));

const optionalText = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .nullable()
  .or(z.literal(''))
  .transform((v) => (v === undefined ? undefined : v ? v : null));

const countryCode = z
  .string()
  .trim()
  .length(2)
  .optional()
  .nullable()
  .or(z.literal(''))
  .transform((v) => (v === undefined ? undefined : v ? v.toUpperCase() : null));

const handleSchema = z.string().trim().min(1).max(120);

export const dealContactInputSchema = z.object({
  firstName: z.string().trim().max(100).optional(),
  lastName: z.string().trim().max(100).optional(),
  role: z.string().trim().max(100).optional(),
  dept: z.string().trim().max(100).optional(),
  email: z.string().trim().email().optional().or(z.literal('')),
  mobile: z.string().trim().max(40).optional(),
  linkedin: z.string().trim().max(500).optional(),
  isPrimary: z.boolean().optional(),
  contactType: z.string().trim().max(50).optional(),
});

export const dealWriteFields = {
  title: z.string().trim().min(1).max(200),
  track: pipelineSlugSchema,
  stage: pipelineSlugSchema,
  status: z.enum(DEAL_STATUSES).optional(),
  priority: z.enum(DEAL_PRIORITIES).optional(),
  value: z.coerce.number().min(0).optional(),
  currency: z.string().trim().min(1).max(8).optional(),
  country: countryCode,
  region: z.string().trim().min(1).max(80).optional(),
  contacts: z.array(dealContactInputSchema).optional(),
  contactPerson: optionalText,
  contactEmail: optionalText,
  linkedinUrl: optionalText,
  contactUrl: optionalText,
  teamMembers: z.array(handleSchema).max(50).optional(),
  accountManager: handleSchema.optional().nullable(),
  successRate: z.coerce.number().int().min(0).max(100).optional().nullable(),
  nextAction: optionalText,
  nextActionDate: optionalDateString,
  notes: z
    .string()
    .trim()
    .max(DEAL_NOTE_MARKDOWN_MAX)
    .optional()
    .nullable()
    .or(z.literal(''))
    .transform((v) => (v === undefined ? undefined : v ? v : null)),
  tags: z.array(z.string().trim().min(1).max(50)).optional(),
  blocked: z.boolean().optional(),
  blockerReason: optionalText,
  submissionDeadline: optionalDateString,
  fundingRateSme: z.coerce.number().min(0).max(100).optional().nullable(),
  maxProjectSize: z.coerce.number().min(0).optional().nullable(),
  expectedPartners: optionalText,
  isConsortiumLead: z.boolean().optional().nullable(),
  eligibleCountries: z
    .array(
      z
        .string()
        .trim()
        .length(2)
        .transform((code) => code.toUpperCase()),
    )
    .optional(),
  callReference: optionalText,
  programme: optionalText,
  eligibilityNotes: optionalText,
};

export const FIELD_RULES: Record<string, string> = {
  spaceSlug: 'The space slug is required.',
  dealId: 'The deal id is required.',
  title: 'The title must be 1 to 200 characters.',
  track: 'The track must be a slug from hypha_get_pipeline_config.',
  stage: 'The stage must be a slug from hypha_get_pipeline_config.',
  notes: 'Notes are at most 20,000 characters.',
  owner:
    'The owner must be a member or delegate of this space, named by handle.',
  accountManager:
    'The account manager must be a member or delegate of this space, named by handle.',
  teamMembers:
    'Each team member must be a member or delegate of this space, named by handle.',
  empty: 'Give at least one field to change.',
};

export function firstFieldError(error: z.ZodError): string {
  return String(error.issues[0]?.path[0] ?? '');
}
