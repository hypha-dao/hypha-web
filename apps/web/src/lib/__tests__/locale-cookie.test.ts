import { describe, expect, it } from 'vitest';
import {
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_COOKIE_NAME,
  localeCookieAssignment,
} from '@hypha-platform/i18n/locale-cookie';

describe('locale cookie', () => {
  it('keeps an explicit choice for a year on every path', () => {
    expect(LOCALE_COOKIE_MAX_AGE).toBe(60 * 60 * 24 * 365);
    expect(localeCookieAssignment('pt')).toBe(
      `${LOCALE_COOKIE_NAME}=pt; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=lax`,
    );
  });

  it('adds Secure only when the page is https', () => {
    expect(localeCookieAssignment('de', { secure: true })).toBe(
      `${LOCALE_COOKIE_NAME}=de; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=lax; Secure`,
    );
  });
});
