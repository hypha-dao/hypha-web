import type { Metadata, Viewport } from 'next';
import { getLocale, getMessages } from 'next-intl/server';

import { hyphaFontVariables } from '@web/lib/hypha-fonts';
import { Html, ThemeProvider } from '@hypha-platform/ui/server';
import { AuthProvider } from '@hypha-platform/authentication';
import { BuyAccountButton, BuyThemeToggle } from '@hypha-platform/epics';
import { Logo, TooltipProvider } from '@hypha-platform/ui';
import { ROOT_URL } from '../constants';
import { LocalizedIntlProvider } from '@web/components/localized-intl-provider';
import { SwrProvider } from '@web/components/swr-provider';

import '@hypha-platform/ui-utils/global.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'Investor Portal',
  description:
    'A simple way to invest in Hypha by bank transfer. Once your transfer arrives, HYPHA is sent to your wallet.',
  icons: {
    icon: [
      {
        url: '/icon/favicon.ico',
        type: 'image/x-icon',
      },
      {
        url: '/icon/favicon-16x16.png',
        type: 'image/png',
        sizes: '16x16',
      },
      {
        url: '/icon/favicon-32x32.png',
        type: 'image/png',
        sizes: '32x32',
      },
      {
        url: '/icon/android-chrome-192x192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        url: '/icon/android-chrome-512x512.png',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
    apple: {
      url: '/icon/apple-touch-icon.png',
      type: 'image/png',
    },
  },
};

/**
 * Standalone buy page. No app chrome and no profile questions — Privy is the
 * only account step, then the bank transfer details.
 */
export default async function BuyLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [locale, messages] = await Promise.all([getLocale(), getMessages()]);

  return (
    <Html
      lang={locale}
      className={hyphaFontVariables}
      themeStorageKey="investor-portal-theme"
      defaultTheme="dark"
    >
      <AuthProvider config={{ appId: process.env.NEXT_PUBLIC_PRIVY_APP_ID! }}>
        <SwrProvider>
          <ThemeProvider
            attribute="class"
            defaultTheme="dark"
            enableSystem={false}
            storageKey="investor-portal-theme"
            disableTransitionOnChange
          >
            <LocalizedIntlProvider locale={locale} messages={messages}>
              <TooltipProvider>
                <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-page-background px-4">
                  <Logo width={96} href={ROOT_URL} />
                  <div className="flex items-center gap-2">
                    <BuyAccountButton />
                    <BuyThemeToggle />
                  </div>
                </header>
                <div className="flex-1 overflow-y-auto bg-page-background">
                  {children}
                </div>
              </TooltipProvider>
            </LocalizedIntlProvider>
          </ThemeProvider>
        </SwrProvider>
      </AuthProvider>
    </Html>
  );
}
