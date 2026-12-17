/**
 * Must match `SPACE_QUEST_DETAIL_SEGMENT` in
 * `packages/core/src/space-quests/paths.ts`. Duplicated so `next.config`
 * can load this file without the core client barrel.
 */
const QUEST_DETAIL_SEGMENT = 'quest';

/**
 * First path segment after `/quests/` that must not redirect onto
 * `/quests/quest/<slug>`. Includes the create page, drafts API names, the
 * new detail namespace itself, and every shared `@aside/[tab]/*` drawer.
 * Keep in step with `space-route-collisions.test.ts`.
 */
export const QUEST_LEGACY_REDIRECT_EXCLUDED_SLUGS = [
  QUEST_DETAIL_SEGMENT,
  'new',
  'drafts',
  'draft-assist',
  'chat',
  'create',
  'edit-scheduled-item',
  'edit-signal',
  'new-scheduled-item',
  'new-signal',
  'notification-centre',
  'select-activate-action',
  'select-create-action',
  'select-navigation-action',
  'select-settings-action',
  'space-configuration',
] as const;

export type QuestLegacyRedirect = {
  source: string;
  destination: string;
  permanent: true;
};

/**
 * Permanent redirects from `/quests/<slug>` to `/quests/quest/<slug>` for
 * the main app, white-label hosts, and embed frames.
 *
 * Exclusions match a complete path segment (`name` followed by `/` or the
 * end of the path) so slugs that only start with an excluded name, such as
 * `new-community` or `quest-launch`, still redirect.
 *
 * `quest` is a valid generated slug, so an exact `/quests/quest` root is
 * redirected to `/quests/quest/quest` without touching canonical
 * `/quests/quest/<slug>` paths.
 *
 * Locale-less `/quests/<slug>` and `/embed/:id/quests/<slug>` cover mapped
 * hosts and embed frames. Those prefixes never match main-app
 * `/:lang/dho/:id/...` paths; the locale the white-label resolver would
 * select is preserved because the public URL is rewritten after this
 * redirect.
 */
export function questLegacyRedirects(
  locales: readonly string[],
): QuestLegacyRedirect[] {
  const lang = `:lang(${locales.join('|')})`;
  const excluded = QUEST_LEGACY_REDIRECT_EXCLUDED_SLUGS.join('|');
  const slug = `:slug((?!(?:${excluded})(?:/|$))[^/]+)`;
  const namespaced = `${QUEST_DETAIL_SEGMENT}/:slug`;
  const exactRoot = QUEST_DETAIL_SEGMENT;
  const exactNamespaced = `${QUEST_DETAIL_SEGMENT}/${QUEST_DETAIL_SEGMENT}`;

  // Locale-required prefixes first, then locale-less host and embed prefixes
  // that never overlap `/:lang/dho/:id/...`.
  const prefixes = [
    `/${lang}/dho/:id/quests`,
    `/${lang}/quests`,
    `/embed/:id/${lang}/quests`,
    `/quests`,
    `/embed/:id/quests`,
  ];

  return prefixes.flatMap((prefix) => [
    {
      source: `${prefix}/${exactRoot}`,
      destination: `${prefix}/${exactNamespaced}`,
      permanent: true,
    },
    {
      source: `${prefix}/${slug}`,
      destination: `${prefix}/${namespaced}`,
      permanent: true,
    },
    {
      source: `${prefix}/${slug}/:path*`,
      destination: `${prefix}/${namespaced}/:path*`,
      permanent: true,
    },
  ]);
}
