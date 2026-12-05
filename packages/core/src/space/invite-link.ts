/**
 * Shareable space invite links.
 *
 * The link is the space URL plus the layout, language, and appearance the
 * inviter chose. Nothing is stored: the query is the whole invite. Locales
 * stay in step with `packages/i18n/src/routing.ts`.
 */

export const SPACE_INVITE_LAYOUTS = ['focus', 'expanded', 'complete'] as const;
export type SpaceInviteLayout = (typeof SPACE_INVITE_LAYOUTS)[number];

export const SPACE_INVITE_THEMES = ['light', 'dark'] as const;
export type SpaceInviteTheme = (typeof SPACE_INVITE_THEMES)[number];

export const SPACE_INVITE_LOCALES = [
  'en',
  'pt',
  'es',
  'fr',
  'de',
  'mk',
  'nl',
  'no',
] as const;
export type SpaceInviteLocale = (typeof SPACE_INVITE_LOCALES)[number];

export const SPACE_INVITE_QUERY = 'invite';
export const SPACE_INVITE_LAYOUT_QUERY = 'layout';
export const SPACE_INVITE_LANG_QUERY = 'lang';
export const SPACE_INVITE_THEME_QUERY = 'theme';

/** Marks a link anyone can open. It is not a stored code. */
export const SPACE_INVITE_SHARE = 'share';

export function parseSpaceInviteLayout(
  value: string | null | undefined,
): SpaceInviteLayout | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return (SPACE_INVITE_LAYOUTS as readonly string[]).includes(trimmed)
    ? (trimmed as SpaceInviteLayout)
    : null;
}

export function parseSpaceInviteTheme(
  value: string | null | undefined,
): SpaceInviteTheme | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === 'light' || trimmed === 'dark' ? trimmed : null;
}

export function parseSpaceInviteLocale(
  value: string | null | undefined,
): SpaceInviteLocale | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return (SPACE_INVITE_LOCALES as readonly string[]).includes(trimmed)
    ? (trimmed as SpaceInviteLocale)
    : null;
}

export function isSpaceInviteShare(value: string): boolean {
  return value.trim() === SPACE_INVITE_SHARE;
}

export type SpaceInviteDefaults = {
  layout?: string | null;
  lang?: string | null;
  theme?: string | null;
};

/**
 * Query for a space overview invite. Layout defaults to Focus, matching the
 * earlier member-invite links. Language and appearance are included when set.
 */
export function spaceInviteSearchParams(
  token: string,
  options?: SpaceInviteDefaults,
): string {
  const params = new URLSearchParams();
  params.set(SPACE_INVITE_QUERY, token);
  params.set(
    SPACE_INVITE_LAYOUT_QUERY,
    parseSpaceInviteLayout(options?.layout) ?? 'focus',
  );
  const lang = parseSpaceInviteLocale(options?.lang);
  if (lang) params.set(SPACE_INVITE_LANG_QUERY, lang);
  const theme = parseSpaceInviteTheme(options?.theme);
  if (theme) params.set(SPACE_INVITE_THEME_QUERY, theme);
  return params.toString();
}

/** Space overview URL that carries the inviter's layout, language, and appearance. */
export function shareInvitePath(input: {
  spaceSlug: string;
  layout: SpaceInviteLayout;
  lang: SpaceInviteLocale;
  theme: SpaceInviteTheme;
}): string {
  const query = spaceInviteSearchParams(SPACE_INVITE_SHARE, {
    layout: input.layout,
    lang: input.lang,
    theme: input.theme,
  });
  return `/${input.lang}/dho/${encodeURIComponent(
    input.spaceSlug,
  )}/overview?${query}`;
}

export function replacePathLocale(pathname: string, locale: string): string {
  const parts = pathname.split('/');
  if (parts.length < 2 || !parts[1]) return pathname;
  parts[1] = locale;
  return parts.join('/');
}
