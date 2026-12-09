'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { LanguageSelect, Logo } from '@hypha-platform/ui';
import {
  localeMetadata,
  routing,
  type Locale,
} from '@hypha-platform/i18n/client';
import { rememberLocale } from '@hypha-platform/i18n/locale-cookie';
import { cn } from '@hypha-platform/ui-utils';

const signupChromeButtonClassName =
  'box-border flex h-[36px] min-h-[36px] w-[36px] shrink-0 cursor-pointer items-center justify-center rounded-none bg-transparent text-neutral-11 outline-none transition-colors duration-150 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring';

export function SignupThemeToggle() {
  const tCommon = useTranslations('Common');
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const dark = resolvedTheme === 'dark';

  return (
    <button
      type="button"
      aria-label={
        dark ? tCommon('switchToLightMode') : tCommon('switchToDarkMode')
      }
      className={signupChromeButtonClassName}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      {mounted ? (
        dark ? (
          <Sun className="size-3.5" strokeWidth={1.25} aria-hidden />
        ) : (
          <Moon className="size-3.5" strokeWidth={1.25} aria-hidden />
        )
      ) : (
        <span className="size-3.5" aria-hidden />
      )}
    </button>
  );
}

export function SignupLanguageSelect() {
  const tCommon = useTranslations('Common');
  const pathname = usePathname();
  const intlLocale = useLocale();
  const pathLocale = useMemo(() => {
    const first = pathname.split('/').filter(Boolean)[0];
    return first && routing.locales.includes(first as Locale) ? first : null;
  }, [pathname]);
  const urlLocale = pathLocale ?? intlLocale;
  const [pendingLocale, setPendingLocale] = useState<string | null>(null);

  useEffect(() => {
    if (pendingLocale != null && pathLocale === pendingLocale) {
      setPendingLocale(null);
    }
  }, [pathLocale, pendingLocale]);

  const locales = routing.locales.map((code) => localeMetadata[code]);

  function handleLocaleChange(nextLocale: string) {
    if (nextLocale === urlLocale) return;
    setPendingLocale(nextLocale);
    rememberLocale(nextLocale);
    const newPathname = pathname.replace(
      new RegExp(`^/${urlLocale}(?=/|$)`),
      `/${nextLocale}`,
    );
    window.location.href = newPathname;
  }

  return (
    <LanguageSelect
      currentLocale={pendingLocale ?? urlLocale}
      locales={locales}
      onLocaleChange={handleLocaleChange}
      ariaLabel={tCommon('selectLanguage')}
    />
  );
}

/** Full-screen welcome chrome shared by Hypha and energy-community signup. */
export function SignupShell({
  children,
  scrollClassName,
}: {
  children: ReactNode;
  scrollClassName?: string;
}) {
  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-background text-foreground">
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 bg-cover bg-[center_right] opacity-50 dark:opacity-30"
        style={{ backgroundImage: 'url(/brand/mycelium.jpg)' }}
      />
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 bg-gradient-to-r from-background via-background/92 to-background/35"
      />
      <div className="fixed top-4 right-4 z-[60] flex items-center gap-1">
        <SignupThemeToggle />
        <SignupLanguageSelect />
      </div>
      <div className={cn('relative h-dvh overflow-y-auto', scrollClassName)}>
        <div className="flex min-h-full w-full flex-col">
          <div className="mx-auto my-auto flex w-full max-w-xl flex-col items-center px-6 py-8 text-center">
            <Logo width={96} />
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
