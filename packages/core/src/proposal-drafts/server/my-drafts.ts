import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { spaceQuestDrafts, spaces } from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import { proposalDraftResumeHref, questDraftResumeHref } from '../paths';
import { getProposalDraftType } from '../registry';
import type { MyDraftItem } from '../types';
import { findProposalDrafts } from './store';

/** At most this many drafts come back from `listMyDrafts`. */
export const MY_DRAFTS_MAX = 100;

/** At most this many spaces can be named in `spaceSlugs`. */
export const MY_DRAFTS_SPACES_MAX = 200;

export type ListMyDraftsInput = {
  /** The signed-in person: only their own drafts are read. */
  personId: number;
  /** Locale prefix of `resumeUrl`. */
  lang?: string;
  /** How many to return, newest first (1 to `MY_DRAFTS_MAX`). */
  limit?: number;
  /**
   * Only the person's drafts in the spaces with these slugs. Left out: their drafts in every
   * space. An empty list matches nothing. It only narrows: a draft of someone else in a named
   * space is still not read.
   */
  spaceSlugs?: readonly string[];
  /**
   * Also list quest drafts someone else wrote and invited this person onto (as lead or member),
   * as the Quests tab of a space does. Off by default: "my drafts" are the ones I started.
   */
  includeInvitedQuestDrafts?: boolean;
};

/**
 * A person's drafts of both kinds, quest drafts and proposal drafts, in one list: most recently
 * edited first, each with what a card needs (title, kind, proposal type, space, when, and the
 * path that opens the create form on it). Payloads are not returned.
 *
 * Only this person's drafts are read: `personId` must be the signed-in person, taken from the
 * session by the caller and never from the request.
 *
 * `limit` counts after `spaceSlugs`: the list is the most recently edited drafts of the named
 * spaces, however many newer drafts the person has elsewhere.
 */
export async function listMyDrafts(
  {
    personId,
    lang = 'en',
    limit = 50,
    spaceSlugs,
    includeInvitedQuestDrafts = false,
  }: ListMyDraftsInput,
  { db }: DbConfig,
): Promise<MyDraftItem[]> {
  const max = Math.max(1, Math.min(Math.trunc(limit) || 1, MY_DRAFTS_MAX));
  const slugs = spaceSlugs
    ? [...new Set(spaceSlugs)].slice(0, MY_DRAFTS_SPACES_MAX)
    : undefined;
  if (slugs && slugs.length === 0) return [];

  const invited = sql`(
    (${spaceQuestDrafts.payload} #>> '{draft,selectedLeadPersonId}') = ${String(
    personId,
  )}
    OR (${spaceQuestDrafts.payload} #> '{draft,members}') @> ${JSON.stringify([
    { personId },
  ])}::jsonb
  )`;

  const [proposalRows, questRows] = await Promise.all([
    findProposalDrafts(
      { authorPersonId: personId, spaceSlugs: slugs, limit: max },
      { db },
    ),
    db
      .select({
        id: spaceQuestDrafts.id,
        name: spaceQuestDrafts.name,
        spaceId: spaceQuestDrafts.spaceId,
        spaceSlug: spaces.slug,
        spaceTitle: spaces.title,
        createdAt: spaceQuestDrafts.createdAt,
        updatedAt: spaceQuestDrafts.updatedAt,
      })
      .from(spaceQuestDrafts)
      .innerJoin(spaces, eq(spaces.id, spaceQuestDrafts.spaceId))
      .where(
        and(
          includeInvitedQuestDrafts
            ? or(eq(spaceQuestDrafts.authorPersonId, personId), invited)
            : eq(spaceQuestDrafts.authorPersonId, personId),
          slugs ? inArray(spaces.slug, slugs) : undefined,
        ),
      )
      .orderBy(desc(spaceQuestDrafts.updatedAt), desc(spaceQuestDrafts.id))
      .limit(max),
  ]);

  const proposals: MyDraftItem[] = proposalRows.map((row) => ({
    key: `proposal:${row.id}`,
    id: row.id,
    kind: 'proposal',
    title: row.title,
    proposalType: row.proposalType,
    proposalTypeLabel: getProposalDraftType(row.proposalType).label,
    spaceId: row.spaceId,
    spaceSlug: row.spaceSlug,
    spaceName: row.spaceTitle,
    resumeUrl: proposalDraftResumeHref(
      lang,
      row.spaceSlug,
      row.proposalType,
      row.id,
    ),
    updatedAt: row.updatedAt,
    createdAt: row.createdAt,
  }));

  const quests: MyDraftItem[] = questRows.map((row) => ({
    key: `quest:${row.id}`,
    id: row.id,
    kind: 'quest',
    title: row.name,
    proposalType: null,
    proposalTypeLabel: null,
    spaceId: row.spaceId,
    spaceSlug: row.spaceSlug,
    spaceName: row.spaceTitle,
    resumeUrl: questDraftResumeHref(lang, row.spaceSlug, row.id),
    updatedAt: row.updatedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  }));

  return sortMyDrafts([...proposals, ...quests]).slice(0, max);
}

/** Most recently edited first; ties keep a fixed order (by kind, then newest id). */
export function sortMyDrafts(items: MyDraftItem[]): MyDraftItem[] {
  return [...items].sort(
    (a, b) =>
      b.updatedAt.localeCompare(a.updatedAt) ||
      a.kind.localeCompare(b.kind) ||
      b.id - a.id,
  );
}
