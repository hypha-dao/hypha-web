/**
 * Static prefix that namespaces quest detail URLs under the Quests tab.
 * Matches `agreements/proposal`, `members/person`, `pipeline/deal`, and
 * `coherence/signal`, so first-level `/quests/[slug]` cannot shadow
 * `@aside/[tab]/*` drawers (settings, create, chat, …).
 */
export const SPACE_QUEST_DETAIL_SEGMENT = 'quest' as const;

/** Relative path from the space root: `quests/quest/<slug>[/<rest>]`. */
export function spaceQuestDetailPath(
  questSlug: string,
  ...rest: string[]
): string {
  return [
    'quests',
    SPACE_QUEST_DETAIL_SEGMENT,
    encodeURIComponent(questSlug),
    ...rest,
  ].join('/');
}

/** Locale-prefixed DHO path of a quest detail page. */
export function spaceQuestDetailHref(
  lang: string,
  spaceSlug: string,
  questSlug: string,
  ...rest: string[]
): string {
  return `/${lang}/dho/${spaceSlug}/${spaceQuestDetailPath(
    questSlug,
    ...rest,
  )}`;
}
