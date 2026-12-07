import { isTabVisible } from './tabs';
import type { DetailView, Tab } from './types';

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
 * A client that opens details in the full app (`detailView`) goes back to
 * the list instead (the page navigates in place, it cannot open a new tab);
 * a proposal whose Agreements tab is not shown falls back to the quest.
 */
export function questCreateHrefs(
  sectionHref: (section: string) => string,
  {
    detailView = 'embedded',
    tabs,
  }: { detailView?: DetailView; tabs?: readonly Tab[] } = {},
): {
  list: string;
  quest: (questSlug: string) => string;
  proposal: (agreementSlug: string, questSlug: string) => string;
} {
  const list = sectionHref('quests');
  if (detailView !== 'embedded') {
    return { list, quest: () => list, proposal: () => list };
  }
  const quest = (questSlug: string) =>
    sectionHref(`quests/${encodeURIComponent(questSlug)}`);
  return {
    list,
    quest,
    proposal: (agreementSlug, questSlug) =>
      isTabVisible(tabs, 'agreements')
        ? sectionHref(
            `agreements/proposal/${encodeURIComponent(agreementSlug)}`,
          )
        : quest(questSlug),
  };
}
