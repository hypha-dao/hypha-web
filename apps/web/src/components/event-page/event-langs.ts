import { routing, type Locale } from '@hypha-platform/i18n/routing';

/** The languages an event is asked for in: `?lang=` first, then the one of the site. */
export function wantedLangs(
  siteLang: string,
  asked: string | string[] | undefined,
): string[] {
  const own = (Array.isArray(asked) ? asked[0] : asked)?.trim().toLowerCase();
  return own && /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(own) && own !== siteLang
    ? [own, siteLang]
    : [siteLang];
}

/** The language of the form's own texts: the first wanted one the app is translated to. */
export function chromeLocale(langs: readonly string[]): Locale {
  const found = langs
    .map((lang) => lang.split('-')[0])
    .find((lang) => routing.locales.includes(lang as Locale));
  return (found as Locale | undefined) ?? routing.defaultLocale;
}
