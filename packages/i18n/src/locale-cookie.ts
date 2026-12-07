/** Cookie next-intl and the white-label host share for the chosen locale. */
export const LOCALE_COOKIE_NAME = 'NEXT_LOCALE';

/** A language choice outlives the browser session: one year. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * `Set-Cookie` / `document.cookie` value for an explicit language choice.
 * `Path=/` so a later visit to any page, including the root, still sends it.
 */
export function localeCookieAssignment(
  locale: string,
  options?: { secure?: boolean },
): string {
  const secure = options?.secure ? '; Secure' : '';
  return `${LOCALE_COOKIE_NAME}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=lax${secure}`;
}

/** Store the language the person just chose, before the next navigation. */
export function rememberLocale(locale: string): void {
  if (typeof document === 'undefined') return;
  const secure =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  document.cookie = localeCookieAssignment(locale, { secure });
}
