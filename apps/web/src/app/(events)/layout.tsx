import type { Metadata, Viewport } from 'next';
import { getLocale, getMessages } from 'next-intl/server';
import { AuthProvider } from '@hypha-platform/authentication';
import { Html } from '@hypha-platform/ui/server';
import { LocalizedIntlProvider } from '@web/components/localized-intl-provider';
import { SwrProvider } from '@web/components/swr-provider';
import { eventPageFontVariables } from '@web/lib/event-page-fonts';
import { hyphaFontVariables } from '@web/lib/hypha-fonts';

import '@hypha-platform/ui-utils/global.css';
import '@web/components/hosted-page/hosted-page.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'Hypha',
  icons: {
    icon: [
      { url: '/icon/favicon.ico', type: 'image/x-icon' },
      {
        url: '/icon/favicon-32x32.png',
        type: 'image/png',
        sizes: '32x32',
      },
    ],
    apple: { url: '/icon/apple-touch-icon.png', type: 'image/png' },
  },
};

/** Public event pages: no app chrome, only sign-in for the form. */
export default async function EventsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [locale, messages] = await Promise.all([getLocale(), getMessages()]);
  return (
    <Html
      lang={locale}
      className={`${hyphaFontVariables} ${eventPageFontVariables}`}
    >
      <AuthProvider config={{ appId: process.env.NEXT_PUBLIC_PRIVY_APP_ID! }}>
        <SwrProvider>
          {/* Only the form's texts: the whole catalog is about 300 KB. */}
          <LocalizedIntlProvider
            locale={locale}
            messages={{ Rsvp: messages.Rsvp }}
          >
            {children}
          </LocalizedIntlProvider>
        </SwrProvider>
      </AuthProvider>
    </Html>
  );
}
