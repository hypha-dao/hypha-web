/**
 * Shareable space invite links.
 *
 * One short code identifies the space. Layout, language, and appearance ride
 * on the query, the way a Discord invite is a short code plus the settings
 * chosen when it was copied. Locales stay in step with
 * `packages/i18n/src/routing.ts`.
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

/** Unambiguous alphabet: no 0/O or 1/I/l. Eight characters, Discord-length. */
const INVITE_CODE_ALPHABET =
  'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ2345679';
const INVITE_CODE_LENGTH = 8;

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

export function isSpaceInviteCode(value: string): boolean {
  if (value.length !== INVITE_CODE_LENGTH) return false;
  for (const char of value) {
    if (!INVITE_CODE_ALPHABET.includes(char)) return false;
  }
  return true;
}

export function createSpaceInviteCode(
  bytes: Uint8Array = crypto.getRandomValues(
    new Uint8Array(INVITE_CODE_LENGTH),
  ),
): string {
  let code = '';
  for (let index = 0; index < INVITE_CODE_LENGTH; index += 1) {
    const byte = bytes[index] ?? 0;
    code += INVITE_CODE_ALPHABET[byte % INVITE_CODE_ALPHABET.length];
  }
  return code;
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

/** Short path anyone can open. The app adds a locale, then redirects. */
export function shareInvitePath(
  code: string,
  options: {
    layout: SpaceInviteLayout;
    lang: SpaceInviteLocale;
    theme: SpaceInviteTheme;
  },
): string {
  const params = new URLSearchParams();
  params.set(SPACE_INVITE_LAYOUT_QUERY, options.layout);
  params.set(SPACE_INVITE_LANG_QUERY, options.lang);
  params.set(SPACE_INVITE_THEME_QUERY, options.theme);
  return `/invite/${code}?${params.toString()}`;
}

/** Where a short invite link lands: the space, in the chosen defaults. */
export function shareInviteDestinationPath(input: {
  lang: SpaceInviteLocale;
  spaceSlug: string;
  code: string;
  layout: SpaceInviteLayout;
  theme: SpaceInviteTheme | null;
}): string {
  const params = new URLSearchParams();
  params.set(SPACE_INVITE_QUERY, input.code);
  params.set(SPACE_INVITE_LAYOUT_QUERY, input.layout);
  params.set(SPACE_INVITE_LANG_QUERY, input.lang);
  if (input.theme) params.set(SPACE_INVITE_THEME_QUERY, input.theme);
  return `/${input.lang}/dho/${encodeURIComponent(
    input.spaceSlug,
  )}/overview?${params.toString()}`;
}

export function replacePathLocale(pathname: string, locale: string): string {
  const parts = pathname.split('/');
  if (parts.length < 2 || !parts[1]) return pathname;
  parts[1] = locale;
  return parts.join('/');
}
