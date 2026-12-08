'use client';

import { NextIntlClientProvider, type AbstractIntlMessages } from 'next-intl';
import { useEffect, useState } from 'react';
import { HYPHA_TIMEZONE, getCookie, setCookie } from '@hypha-platform/cookie';
import { getBrowserTimeZone, isValidTimeZone } from '@hypha-platform/ui-utils';

type LocalizedIntlProviderProps = {
  children: React.ReactNode;
  locale: string;
  messages: Record<string, unknown>;
};

const TIMEZONE_COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
const SSR_FALLBACK_TIME_ZONE = 'UTC';

/** Missing chrome keys must not take the whole app to the maintenance page. */
function onIntlError(error: { code: string }) {
  if (error.code === 'MISSING_MESSAGE') {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(error);
    }
    return;
  }
  console.error(error);
}

function messageFallback({
  namespace,
  key,
}: {
  namespace?: string;
  key: string;
}) {
  return namespace ? `${namespace}.${key}` : key;
}

export function LocalizedIntlProvider({
  children,
  locale,
  messages,
}: LocalizedIntlProviderProps) {
  // SSR-safe default — never read document/cookies during render.
  const [timeZone, setTimeZone] = useState(SSR_FALLBACK_TIME_ZONE);

  useEffect(() => {
    const fromCookie = getCookie(HYPHA_TIMEZONE);
    const browserTimeZone = isValidTimeZone(fromCookie)
      ? fromCookie
      : getBrowserTimeZone();

    setTimeZone(browserTimeZone);
    setCookie(
      HYPHA_TIMEZONE,
      browserTimeZone,
      new Date(Date.now() + TIMEZONE_COOKIE_MAX_AGE_MS),
    );
  }, []);

  return (
    <NextIntlClientProvider
      locale={locale}
      messages={messages as AbstractIntlMessages}
      timeZone={timeZone}
      onError={onIntlError}
      getMessageFallback={messageFallback}
    >
      {children}
    </NextIntlClientProvider>
  );
}
