'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { LanguageSelect } from '@hypha-platform/ui';
import { routing, localeMetadata } from '@hypha-platform/i18n/client';
import { rememberLocale } from '@hypha-platform/i18n/locale-cookie';
import { useWhiteLabel } from './white-label-provider';
import { localeSwitchHref } from '@web/lib/white-label/locale-switch';

/**
 * Language choice of a white-label page, in the Space header next to the
 * account control, on a host and in the frame (read-only ones too).
 *
 * Not `ConnectedLanguageSelect`: that one swaps a leading `/<locale>` of a
 * main-app path, which is wrong under `/embed/<slug>` and on a host, and its
 * active language comes from the URL, while here it can come from the cookie
 * or the browser. It shares the presentational `LanguageSelect`, with the
 * active language taken from the server-resolved page language.
 *
 * Choosing a language stores `NEXT_LOCALE` and navigates to the same page in
 * that language (see `localeSwitchHref`). A later visit with no locale in the
 * path — the host root, or the frame's `/embed/<slug>` — uses the cookie.
 */
export function WhiteLabelLanguageControl({
  variant = 'banner',
}: {
  /**
   * `banner` is the frame's control over the banner image. `menu` is a row in
   * the host's profile menu (its choices open as a submenu of that menu).
   */
  variant?: 'banner' | 'menu';
} = {}) {
  const ctx = useWhiteLabel();
  const t = useTranslations('Navigation');
  const locales = React.useMemo(
    () => routing.locales.map((code) => localeMetadata[code]),
    [],
  );
  if (!ctx) return null;

  return (
    <LanguageSelect
      variant={variant}
      navigation={variant === 'menu' ? 'submenu' : undefined}
      currentLocale={ctx.lang}
      locales={locales}
      ariaLabel={t('selectLanguage')}
      footerNote={t('languageContentNote')}
      onLocaleChange={(next) => {
        if (next === ctx.lang) return;
        rememberLocale(next);
        window.location.assign(
          localeSwitchHref(
            ctx,
            window.location.pathname,
            window.location.search,
            next,
            routing.locales,
          ),
        );
      }}
    />
  );
}
