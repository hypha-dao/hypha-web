'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { LanguageSelect } from '@hypha-platform/ui';
import { routing, localeMetadata } from '@hypha-platform/i18n/client';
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
 * Choosing a language is a full navigation to the same page in the new
 * language (see `localeSwitchHref`), so the middleware resolves it: on a host
 * it sets the locale cookie; in the frame the path alone carries it.
 */
export function WhiteLabelLanguageControl() {
  const ctx = useWhiteLabel();
  const t = useTranslations('Navigation');
  const locales = React.useMemo(
    () => routing.locales.map((code) => localeMetadata[code]),
    [],
  );
  if (!ctx) return null;

  return (
    <LanguageSelect
      variant="banner"
      currentLocale={ctx.lang}
      locales={locales}
      ariaLabel={t('selectLanguage')}
      footerNote={t('languageContentNote')}
      onLocaleChange={(next) => {
        if (next === ctx.lang) return;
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
