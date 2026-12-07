import { defineRouting } from 'next-intl/routing';
import { LOCALE_COOKIE_MAX_AGE, LOCALE_COOKIE_NAME } from './locale-cookie';

export const routing = defineRouting({
  locales: ['en', 'pt', 'es', 'fr', 'de', 'mk', 'nl', 'no'],
  defaultLocale: 'en',
  localePrefix: 'always',
  // Default is a session cookie, so a chosen language was forgotten on the
  // next visit and Accept-Language won again.
  localeCookie: {
    name: LOCALE_COOKIE_NAME,
    maxAge: LOCALE_COOKIE_MAX_AGE,
    path: '/',
    sameSite: 'lax',
  },
});

export type Locale = (typeof routing.locales)[number];
