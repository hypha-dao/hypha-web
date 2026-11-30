'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { Clock, Link2Off, Moon, ShieldAlert, Sun } from 'lucide-react';
import { Logo } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

/**
 * The frame every authorization-server page uses: the Hypha mark and the theme switch on top, the
 * content centred below it, over the home page's mycelium field (set in the layout). The theme
 * switch is here and not in the layout because it needs the page's language.
 */
export function AuthFrame({
  children,
  wide = false,
}: {
  children: React.ReactNode;
  /** The connected-apps page lists several cards and needs more room. */
  wide?: boolean;
}) {
  return (
    <>
      <header className="flex h-14 shrink-0 items-center justify-between px-4 sm:px-6">
        <Logo width={88} />
        <ThemeToggle />
      </header>
      <main
        className={cn(
          'mx-auto flex w-full flex-1 flex-col gap-4 px-4 pb-16 pt-4 sm:pt-12',
          wide ? 'max-w-2xl' : 'max-w-[30rem]',
        )}
      >
        {children}
      </main>
    </>
  );
}

/** The paper surface the content sits on: the same veil over the field as the home cards. */
export function AuthCard({
  children,
  className,
  as: Tag = 'section',
}: {
  children: React.ReactNode;
  className?: string;
  as?: 'section' | 'li' | 'div';
}) {
  return (
    <Tag
      className={cn(
        'flex flex-col gap-6 border border-border/70 bg-background/85 p-5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] backdrop-blur-[18px] sm:p-7',
        className,
      )}
    >
      {children}
    </Tag>
  );
}

/** Page and card titles in the platform's heading face. */
export function AuthTitle({
  children,
  className,
  as: Tag = 'h1',
}: {
  children: React.ReactNode;
  className?: string;
  as?: 'h1' | 'h2';
}) {
  return (
    <Tag
      className={cn(
        '[font-family:var(--font-family-heading)] font-medium leading-tight tracking-[-0.03em] text-foreground',
        Tag === 'h1' ? 'text-6' : 'text-4',
        className,
      )}
    >
      {children}
    </Tag>
  );
}

/**
 * A page that only says something: an expired or invalid approval, a sign-in that failed, an
 * account that is not enabled. One icon, one title, one message, and the action that helps.
 */
const STATUS_ICONS = {
  expired: Clock,
  invalid: Link2Off,
  denied: ShieldAlert,
} as const;

export function AuthStatus({
  icon,
  tone = 'neutral',
  title,
  message,
  detail,
  children,
}: {
  /** A name, not a component: server pages render this too. */
  icon: keyof typeof STATUS_ICONS;
  tone?: 'neutral' | 'warn';
  title: string;
  message: string;
  /** A second, quieter line (what to do next). */
  detail?: string;
  /** Actions. */
  children?: React.ReactNode;
}) {
  const Icon = STATUS_ICONS[icon];
  return (
    <div className="flex flex-col items-center gap-4 py-2 text-center">
      <span
        aria-hidden
        className={cn(
          'flex size-11 items-center justify-center border',
          tone === 'warn'
            ? 'border-warning-7 bg-warning-2 text-warning-11'
            : 'border-border bg-background-2 text-neutral-11',
        )}
      >
        <Icon className="size-5" strokeWidth={1.5} />
      </span>
      <div className="flex flex-col items-center gap-2">
        <AuthTitle>{title}</AuthTitle>
        <p role="alert" className="max-w-sm text-3 text-foreground">
          {message}
        </p>
        {detail ? (
          <p className="max-w-sm text-2 text-neutral-11">{detail}</p>
        ) : null}
      </div>
      {children ? (
        <div className="flex w-full flex-col gap-2">{children}</div>
      ) : null}
    </div>
  );
}

function ThemeToggle() {
  const t = useTranslations('AuthServer');
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  // Before mounting the theme is unknown: render as on the server, so hydration matches.
  const dark = mounted && resolvedTheme === 'dark';
  return (
    <button
      type="button"
      aria-label={dark ? t('theme.toLight') : t('theme.toDark')}
      className="flex size-9 items-center justify-center text-neutral-11 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      {mounted ? (
        dark ? (
          <Sun className="size-4" strokeWidth={1.5} aria-hidden />
        ) : (
          <Moon className="size-4" strokeWidth={1.5} aria-hidden />
        )
      ) : (
        <span className="size-4" aria-hidden />
      )}
    </button>
  );
}
