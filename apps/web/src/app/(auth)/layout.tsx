import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';

import { hyphaFontVariables } from '@web/lib/hypha-fonts';
import { NONCE_HEADER } from '@web/lib/auth-pages-csp';
import { Html, ThemeProvider } from '@hypha-platform/ui/server';
import { AuthProvider } from '@hypha-platform/authentication';
import { MemberHomeBanner, TooltipProvider } from '@hypha-platform/ui';
import { routing } from '@hypha-platform/i18n/routing';
import {
  AUTH_SERVER_LANG_COOKIE,
  resolveAuthLocale,
} from '@hypha-platform/auth-server/client';

import '@hypha-platform/ui-utils/global.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: 'Hypha',
  robots: { index: false, follow: false },
};

/**
 * Root layout of the authorization server pages (login, consent). Separate from the
 * app's layout on purpose: no app chrome, no panels, no language routing; only the home page's
 * mycelium field, the theme and the Privy provider the login page needs. Each page draws its own
 * top bar (the Hypha mark and the theme switch, see auth/_lib/frame.tsx) in its language. The pages pick their
 * language themselves (see auth/_lib/intl.tsx); `lang` here follows the cookie and the browser,
 * and the page corrects it when `?lang=` was used.
 */
export default async function AuthServerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const { locale } = resolveAuthLocale({
    cookie: cookieStore.get(AUTH_SERVER_LANG_COOKIE)?.value,
    acceptLanguage: headerStore.get('accept-language'),
    supported: routing.locales,
    fallback: routing.defaultLocale,
  });
  // The page's policy allows inline scripts only with this nonce (src/lib/auth-pages-middleware.ts).
  const nonce = headerStore.get(NONCE_HEADER) ?? undefined;
  return (
    <Html lang={locale} className={hyphaFontVariables} nonce={nonce}>
      <AuthProvider config={{ appId: process.env.NEXT_PUBLIC_PRIVY_APP_ID! }}>
        <ThemeProvider
          nonce={nonce}
          attribute="class"
          defaultTheme="light"
          enableSystem={false}
          storageKey="theme"
          disableTransitionOnChange
        >
          <TooltipProvider>
            <div className="relative isolate flex min-h-full flex-1 flex-col">
              {/* The home page's mycelium field, fixed behind the content. */}
              <div
                aria-hidden
                className="pointer-events-none fixed inset-0 -z-10"
              >
                <MemberHomeBanner className="member-home-banner--subtle" />
              </div>
              {children}
            </div>
          </TooltipProvider>
        </ThemeProvider>
      </AuthProvider>
    </Html>
  );
}
