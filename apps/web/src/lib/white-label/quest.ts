/**
 * Checks for the quest detail pages of the white-label tree. Pure, so they can
 * be tested without the pages.
 */

/**
 * Segments a quest slug never takes (`RESERVED_QUEST_SLUGS` in core): the
 * create page and the drafts routes beside `quests/[questSlug]`.
 */
export const RESERVED_QUEST_SLUGS: readonly string[] = [
  'new',
  'drafts',
  'draft-assist',
];

/**
 * The quest slug a detail URL names, or `null` when the page is not a served
 * quest detail: a segment that does not decode, an empty one, or a reserved
 * segment (never a quest slug).
 */
export function servedQuestSlug(raw: string): string | null {
  let slug: string;
  try {
    slug = decodeURIComponent(raw).trim();
  } catch {
    return null;
  }
  return slug && !RESERVED_QUEST_SLUGS.includes(slug) ? slug : null;
}

/**
 * The tab a `[questTab]` segment names when it is served here, or `null` (the
 * 404). Overview is the bare detail URL; Settings (edit controls only) is not
 * served.
 */
export function servedQuestTab(raw: string): 'updates' | null {
  return raw === 'updates' ? 'updates' : null;
}

/**
 * Where the quest create page sends people (list, a quest, a proposal), as
 * URLs of this tree. `sectionHref` is the white-label section URL builder.
 */
export function questCreateHrefs(sectionHref: (section: string) => string): {
  list: string;
  quest: (questSlug: string) => string;
  proposal: (agreementSlug: string) => string;
} {
  return {
    list: sectionHref('quests'),
    quest: (questSlug) =>
      sectionHref(`quests/${encodeURIComponent(questSlug)}`),
    proposal: (agreementSlug) =>
      sectionHref(`agreements/proposal/${encodeURIComponent(agreementSlug)}`),
  };
}
