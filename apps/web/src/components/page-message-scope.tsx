import { loadLocaleMessages } from '@hypha-platform/i18n/messages';

import { BootGate } from './boot-gate';
import { LocalizedIntlProvider } from './localized-intl-provider';

/**
 * Full catalog for the page only. The root chrome keeps the smaller shell set
 * and can paint before this boundary resolves.
 */
export async function PageMessageScope({
  locale,
  children,
}: {
  locale: string;
  children: React.ReactNode;
}) {
  const { messages } = await loadLocaleMessages(locale);
  return (
    <LocalizedIntlProvider locale={locale} messages={messages}>
      <BootGate id="page" />
      {children}
    </LocalizedIntlProvider>
  );
}
