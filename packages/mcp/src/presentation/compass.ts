import { z } from 'zod';
import type {
  CompassRemovedSection,
  CompassSectionDetail,
  CompassSectionItem,
} from '@hypha-platform/core/server';
import { TOOLS } from '../descriptions';
import { userText } from './user-text';

export const COMPASS_STATUSES = [
  'not_started',
  'draft',
  'proposed',
  'rejected',
  'ratified',
] as const;
export const COMPASS_FILTERS = [
  'all',
  'proposed',
  'accepted',
  'rejected',
  'drafts',
] as const;
export const COMPASS_PENDING = ['add', 'remove'] as const;

export type CompassTextMode = 'none' | 'excerpt' | 'full';

export const COMPASS_TEXT_CAPS = {
  title: 80,
  markdownExcerpt: 500,
  markdownFull: 80_000,
  lastEditorName: 200,
} as const;

const D = TOOLS.hypha_list_compass_sections.fields;

const userTextSchema = z.object({
  title: z.string().nullable(),
  officialMarkdown: z.string().nullable(),
  draftMarkdown: z.string().nullable(),
  lastEditorName: z.string().nullable(),
  truncated: z.array(
    z.enum(['title', 'officialMarkdown', 'draftMarkdown', 'lastEditorName']),
  ),
});

const proposalSchema = z
  .object({
    slug: z.string(),
    url: z.string(),
    status: z.enum(['accepted', 'rejected', 'onVoting']).nullable(),
  })
  .nullable();

export const compassSectionItemSchema = z.object({
  key: z.string().describe(D.key),
  url: z.string(),
  status: z.enum(COMPASS_STATUSES).describe(D.status),
  pendingChange: z.enum(COMPASS_PENDING).nullable().describe(D.pendingChange),
  isCustom: z.boolean(),
  version: z.number(),
  hasDraftChanges: z.boolean(),
  proposable: z.boolean().describe(D.proposable),
  discussion: z.enum(['ready', 'not_ready']).describe(D.discussion),
  proposal: proposalSchema,
  ratified: z.object({ slug: z.string(), url: z.string() }).nullable(),
  proposeUrl: z.string().nullable().describe(D.proposeUrl),
  updatedAt: z.string(),
  contributorCount: z.number(),
  userText: userTextSchema,
});

export const compassRemovedSchema = z.object({
  key: z.string(),
  url: z.string(),
  userText: z.object({
    title: z.string().nullable(),
    truncated: z.array(z.literal('title')),
  }),
  removedAt: z.string().nullable(),
});

export const compassCountsSchema = z.object({
  all: z.number(),
  proposed: z.number(),
  accepted: z.number(),
  rejected: z.number(),
  drafts: z.number(),
});

export const compassSectionDetailSchema = compassSectionItemSchema.extend({
  spaceSlug: z.string(),
  removed: z.boolean(),
  asOf: z.string(),
  userText: z.object({
    title: z.string().nullable(),
    officialMarkdown: z.string().nullable(),
    draftMarkdown: z.string().nullable(),
    lastEditorName: z.string().nullable(),
    markdown: z.string().nullable(),
    truncated: z.array(
      z.enum([
        'title',
        'officialMarkdown',
        'draftMarkdown',
        'lastEditorName',
        'markdown',
      ]),
    ),
  }),
});

export type CompassUrls = {
  sectionUrl: (key: string) => string;
  proposalUrl: (slug: string) => string;
  proposeUrl: (key: string) => string;
};

function sectionUserText(
  item: CompassSectionItem,
  text: CompassTextMode,
  extra?: { markdown?: string },
) {
  const markdownMax =
    text === 'full'
      ? COMPASS_TEXT_CAPS.markdownFull
      : COMPASS_TEXT_CAPS.markdownExcerpt;
  const include = text !== 'none';
  const fields = {
    title: { value: item.title, max: COMPASS_TEXT_CAPS.title },
    officialMarkdown: {
      value: include ? item.officialMarkdown : null,
      max: markdownMax,
      atWordBoundary: text === 'excerpt',
    },
    draftMarkdown: {
      value: include ? item.draftMarkdown : null,
      max: markdownMax,
      atWordBoundary: text === 'excerpt',
    },
    lastEditorName: {
      value: item.lastEditorName,
      max: COMPASS_TEXT_CAPS.lastEditorName,
    },
  };
  if (!extra) return userText(fields);
  return userText({
    ...fields,
    markdown: {
      value: extra.markdown ?? null,
      max: COMPASS_TEXT_CAPS.markdownFull,
    },
  });
}

export function presentCompassSection(
  item: CompassSectionItem,
  urls: CompassUrls,
  text: CompassTextMode = 'excerpt',
) {
  return {
    key: item.key,
    url: urls.sectionUrl(item.key),
    status: item.status,
    pendingChange: item.pendingChange,
    isCustom: item.isCustom,
    version: item.version,
    hasDraftChanges: item.hasDraftChanges,
    proposable: item.proposable,
    discussion: item.discussion,
    proposal: item.proposal
      ? {
          slug: item.proposal.slug,
          url: urls.proposalUrl(item.proposal.slug),
          status: item.proposal.status,
        }
      : null,
    ratified: item.ratified
      ? {
          slug: item.ratified.slug,
          url: urls.proposalUrl(item.ratified.slug),
        }
      : null,
    proposeUrl: item.proposable ? urls.proposeUrl(item.key) : null,
    updatedAt: item.updatedAt,
    contributorCount: item.contributorCount,
    userText: sectionUserText(item, text),
  };
}

export function presentCompassSectionDetail(
  item: CompassSectionDetail,
  urls: CompassUrls,
) {
  return {
    ...presentCompassSection(item, urls, 'full'),
    spaceSlug: item.spaceSlug,
    removed: item.removed,
    asOf: item.asOf,
    userText: sectionUserText(item, 'full', { markdown: item.markdown }),
  };
}

export function presentCompassRemoved(
  item: CompassRemovedSection,
  sectionUrl: (key: string) => string,
) {
  return {
    key: item.key,
    url: sectionUrl(item.key),
    userText: userText({
      title: { value: item.title, max: COMPASS_TEXT_CAPS.title },
    }),
    removedAt: item.removedAt,
  };
}
