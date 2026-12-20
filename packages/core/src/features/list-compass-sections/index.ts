import 'server-only';

import { z } from 'zod';

import type { ReadCtx } from '../../data-access/types';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { syncSpaceContextProposalStatuses } from '../../data-access/space-context';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import {
  SPACE_CONTEXT_FILTERS,
  type SpaceContextFilter,
  type SpaceContextPendingChange,
  type SpaceContextStatus,
} from '../../space-context/constants';
import {
  isProposableSection,
  officialSectionMarkdown,
  sectionMatchesFilter,
} from '../../space-context/sections';
import type { SpaceContextSectionRecord } from '../../space-context/types';

const listSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    filter: z.enum(SPACE_CONTEXT_FILTERS).optional(),
  })
  .strict();

export type ListCompassSectionsInput = z.input<typeof listSchema>;

export type CompassSectionItem = {
  key: string;
  status: SpaceContextStatus;
  pendingChange: SpaceContextPendingChange | null;
  isCustom: boolean;
  version: number;
  hasDraftChanges: boolean;
  proposable: boolean;
  discussion: 'ready' | 'not_ready';
  proposal: {
    slug: string;
    status: 'accepted' | 'rejected' | 'onVoting' | null;
  } | null;
  ratified: { slug: string } | null;
  updatedAt: string;
  contributorCount: number;
  title: string;
  officialMarkdown: string | null;
  draftMarkdown: string | null;
  lastEditorName: string | null;
};

export type CompassRemovedSection = {
  key: string;
  title: string;
  removedAt: string | null;
};

export type CompassCounts = {
  all: number;
  proposed: number;
  accepted: number;
  rejected: number;
  drafts: number;
};

export type ListCompassSectionsData = {
  spaceSlug: string;
  items: CompassSectionItem[];
  removed: CompassRemovedSection[];
  counts: CompassCounts;
  asOf: string;
};

export function presentCompassSection(
  section: SpaceContextSectionRecord,
): CompassSectionItem {
  const official = officialSectionMarkdown(section);
  return {
    key: section.sectionKey,
    status: section.status,
    pendingChange: section.pendingChange,
    isCustom: section.isCustom,
    version: section.version,
    hasDraftChanges: section.hasDraftChanges,
    proposable: isProposableSection(section),
    discussion: section.chatRoomId ? 'ready' : 'not_ready',
    proposal: section.proposalSlug
      ? { slug: section.proposalSlug, status: section.proposalStatus }
      : null,
    ratified: section.ratifiedSlug ? { slug: section.ratifiedSlug } : null,
    updatedAt: section.updatedAt,
    contributorCount: section.contributorCount,
    title: section.title,
    officialMarkdown: official,
    draftMarkdown:
      section.hasDraftChanges ||
      (official == null && section.markdown.trim() !== '')
        ? section.markdown
        : null,
    lastEditorName: section.lastEditorName,
  };
}

function countsOf(sections: SpaceContextSectionRecord[]): CompassCounts {
  const match = (filter: SpaceContextFilter) =>
    sections.filter((section) => sectionMatchesFilter(section, filter)).length;
  return {
    all: match('all'),
    proposed: match('proposed'),
    accepted: match('accepted'),
    rejected: match('rejected'),
    drafts: match('drafts'),
  };
}

/**
 * Feature function "list Compass sections": the Compass (Space Context) of one space the caller
 * may see. Status is synced with the linked proposal first, as the Compass page does. Filtering
 * matches the Compass tabs (All / On voting / Accepted / Rejected / Drafts). Removed sections are
 * listed separately so a member can restore one. No person ids, document ids or room ids.
 */
export async function listCompassSections(
  input: ListCompassSectionsInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: ListCompassSectionsData } | Failure> {
  const parsed = listSchema.safeParse(input);
  if (!parsed.success) {
    return failure('invalid_input', 'The space slug is required.', {
      field: 'spaceSlug',
    });
  }
  const { spaceSlug } = parsed.data;
  const filter = parsed.data.filter ?? 'all';

  const host = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
  if (!host) return failure('not_found', 'Space not found');

  const decision = await decideSpaceAccess(host, ctx, {
    publicData: 'open',
  });
  if (decision.outcome === 'none') {
    return decision.failure.code === 'access_check_failed'
      ? decision.failure
      : failure('not_found', 'Space not found');
  }

  const overview = await syncSpaceContextProposalStatuses(ctx, { spaceSlug });
  if (!overview) return failure('not_found', 'Space not found');

  const items = overview.sections
    .filter((section) => sectionMatchesFilter(section, filter))
    .map(presentCompassSection);

  return {
    ok: true,
    data: {
      spaceSlug: overview.spaceSlug,
      items,
      removed: overview.removedSections.map((section) => ({
        key: section.sectionKey,
        title: section.title,
        removedAt: section.removedAt,
      })),
      counts: countsOf(overview.sections),
      asOf: new Date().toISOString(),
    },
  };
}
