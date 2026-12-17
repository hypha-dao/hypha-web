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
 */
export function questLegacyRedirects(
  locales: readonly string[],
): QuestLegacyRedirect[] {
  const lang = `:lang(${locales.join('|')})`;
  const excluded = QUEST_LEGACY_REDIRECT_EXCLUDED_SLUGS.join('|');
  const slug = `:slug((?!${excluded})[^/]+)`;
  const namespaced = `${QUEST_DETAIL_SEGMENT}/:slug`;
  return [
    {
      source: `/${lang}/dho/:id/quests/${slug}`,
      destination: `/${lang}/dho/:id/quests/${namespaced}`,
      permanent: true,
    },
    {
      source: `/${lang}/dho/:id/quests/${slug}/:path*`,
      destination: `/${lang}/dho/:id/quests/${namespaced}/:path*`,
      permanent: true,
    },
    {
      source: `/${lang}/quests/${slug}`,
      destination: `/${lang}/quests/${namespaced}`,
      permanent: true,
    },
    {
      source: `/${lang}/quests/${slug}/:path*`,
      destination: `/${lang}/quests/${namespaced}/:path*`,
      permanent: true,
    },
    {
      source: `/embed/:id/${lang}/quests/${slug}`,
      destination: `/embed/:id/${lang}/quests/${namespaced}`,
      permanent: true,
    },
    {
      source: `/embed/:id/${lang}/quests/${slug}/:path*`,
      destination: `/embed/:id/${lang}/quests/${namespaced}/:path*`,
      permanent: true,
    },
  ];
}
