import { z } from 'zod';
import type {
  ProposalDraftDetail,
  ProposalDraftSummary,
  ProposalDraftTypeInfo,
} from '@hypha-platform/core/server';
import { TOOLS } from '../descriptions';
import { sanitiseUserText } from '../sanitiser';
import { userText, USER_TEXT_CAPS } from './user-text';

const L = TOOLS.hypha_list_proposal_drafts.fields;
const G = TOOLS.hypha_get_proposal_draft.fields;
const T = TOOLS.hypha_list_proposal_types.fields;

/** The longest text kept from one field of a draft. */
const FIELD_TEXT_MAX = 20_000;
/** How deep a draft's fields are walked; deeper values are dropped. */
const FIELD_DEPTH_MAX = 8;

export const proposalDraftIssueSchema = z.object({
  field: z.string(),
  problem: z.string(),
});

export function presentProposalDraftIssues(
  issues: readonly { path: string; message: string }[],
): z.infer<typeof proposalDraftIssueSchema>[] {
  return issues.map((issue) => ({
    field: issue.path,
    problem: issue.message,
  }));
}

export const proposalDraftListItemSchema = z.object({
  id: z.number(),
  url: z.string().describe(L.url),
  spaceSlug: z.string(),
  proposalType: z.string(),
  proposalTypeLabel: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  userText: z
    .object({
      title: z.string().nullable(),
      spaceTitle: z.string().nullable(),
      truncated: z.array(z.enum(['title', 'spaceTitle'])),
    })
    .describe(L.userText),
});
export type ProposalDraftListPresented = z.infer<
  typeof proposalDraftListItemSchema
>;

export function presentProposalDraftListItem(
  item: ProposalDraftSummary,
  url: string,
): ProposalDraftListPresented {
  return {
    id: item.id,
    url,
    spaceSlug: item.spaceSlug,
    proposalType: item.proposalType,
    proposalTypeLabel: item.proposalTypeLabel,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    userText: userText<'title' | 'spaceTitle'>({
      title: { value: item.title || null, max: USER_TEXT_CAPS.title },
      spaceTitle: { value: item.spaceTitle, max: USER_TEXT_CAPS.title },
    }),
  };
}

export const proposalDraftDetailSchema = proposalDraftListItemSchema.extend({
  userText: z
    .object({
      title: z.string().nullable(),
      spaceTitle: z.string().nullable(),
      fields: z.record(z.string(), z.unknown()),
      truncated: z.array(z.string()),
    })
    .describe(G.userText),
  openIssues: z.array(proposalDraftIssueSchema).describe(G.openIssues),
});
export type ProposalDraftDetailPresented = z.infer<
  typeof proposalDraftDetailSchema
>;

/** A field name as it may be shown: the form's own names pass, anything else is dropped. */
const SAFE_KEY = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * A draft's fields with every text inside sanitised. Field names come from the form; a key that
 * is not a plain name (a draft saved by the app may hold any JSON) is left out.
 */
function sanitiseFields(
  value: unknown,
  path: string,
  truncated: string[],
  depth = 0,
): unknown {
  if (typeof value === 'string') {
    const clean = sanitiseUserText(value, FIELD_TEXT_MAX, {
      atWordBoundary: true,
    });
    if (clean.truncated) truncated.push(path);
    return clean.text;
  }
  if (value === null || typeof value !== 'object') return value;
  if (depth >= FIELD_DEPTH_MAX) return null;
  if (Array.isArray(value)) {
    return value.map((item, index) =>
      sanitiseFields(item, `${path}.${index}`, truncated, depth + 1),
    );
  }
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!SAFE_KEY.test(key)) continue;
    out[key] = sanitiseFields(
      item,
      path ? `${path}.${key}` : key,
      truncated,
      depth + 1,
    );
  }
  return out;
}

export function presentProposalDraftDetail(
  item: ProposalDraftDetail,
  url: string,
): ProposalDraftDetailPresented {
  const base = presentProposalDraftListItem(item, url);
  const truncated: string[] = [...base.userText.truncated];
  const fields = sanitiseFields(item.fields, '', truncated) as Record<
    string,
    unknown
  >;
  return {
    ...base,
    userText: {
      title: base.userText.title,
      spaceTitle: base.userText.spaceTitle,
      fields,
      truncated,
    },
    openIssues: presentProposalDraftIssues(item.openIssues),
  };
}

/**
 * One field of a create form. Nested shapes (`items`, `fields`, `anyOf`) repeat this shape; they
 * are published as open values so the schema stays flat for every client's validator.
 */
const fieldSpecSchema = z.object({
  name: z.string(),
  required: z.boolean(),
  type: z.string(),
  values: z.array(z.union([z.string(), z.number(), z.boolean()])).optional(),
  rules: z.array(z.string()).optional(),
  items: z.unknown().optional(),
  fields: z.array(z.unknown()).optional(),
  anyOf: z.array(z.unknown()).optional(),
});

export const proposalTypeSchema = z.object({
  proposalType: z.string().describe(T.proposalType),
  label: z.string(),
  description: z.string(),
  group: z.enum(['proposal', 'space-settings', 'energy']).describe(T.group),
  requiredFields: z.array(z.string()).describe(T.requiredFields),
  optionalFields: z.array(z.string()).describe(T.optionalFields),
  fields: z.array(fieldSpecSchema).optional().describe(T.fields),
});
export type ProposalTypePresented = z.infer<typeof proposalTypeSchema>;

/** A proposal type; `full` adds every field's shape (asked for one type at a time). */
export function presentProposalType(
  type: ProposalDraftTypeInfo,
  full: boolean,
): ProposalTypePresented {
  return {
    proposalType: type.key,
    label: type.label,
    description: type.description,
    group: type.group,
    requiredFields: type.fields
      .filter((field) => field.required)
      .map((field) => field.name),
    optionalFields: type.fields
      .filter((field) => !field.required)
      .map((field) => field.name),
    ...(full ? { fields: type.fields } : {}),
  };
}
