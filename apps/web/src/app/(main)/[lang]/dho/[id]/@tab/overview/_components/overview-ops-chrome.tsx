'use client';

import Link from 'next/link';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useBootCovering } from '@hypha-platform/epics/boot-hold';
import type { ComponentType, ReactNode } from 'react';

export function OverviewQuiet({ children }: { children: ReactNode }) {
  return <p className="text-2 text-neutral-11">{children}</p>;
}

export function OverviewRowsSkeleton({ rows = 3 }: { rows?: number }) {
  const covering = useBootCovering();
  if (covering) return null;
  return (
    <div className="grid gap-3" aria-hidden>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className={cn(
            'h-4 bg-muted',
            index === 0 ? 'w-2/3' : index === 1 ? 'w-1/2' : 'w-3/5',
          )}
        />
      ))}
    </div>
  );
}

export function OverviewWidgetShell({
  children,
  className,
  padding = true,
}: {
  children: ReactNode;
  className?: string;
  padding?: boolean;
}) {
  return (
    <section
      className={cn(
        'min-w-0 border border-border bg-background',
        padding && 'p-5 sm:p-7',
        className,
      )}
    >
      {children}
    </section>
  );
}

/** Same size as the Agreements proposal-card title (`text-3` = 16px = `size-4`). */
export const OVERVIEW_SECTION_HEADING_ICON = 'size-4 shrink-0 text-neutral-11';

/** Alias kept for widgets that imported the older 14px header icon token. */
export const OVERVIEW_HEADER_ICON = OVERVIEW_SECTION_HEADING_ICON;

/**
 * Same size as the proposal title inside the Agreements `DocumentCard`
 * (`CardTitle` + `text-3 font-medium`). Truncation stays for SEE MORE.
 */
export const OVERVIEW_SECTION_TITLE =
  'craft-page-title min-w-0 flex-1 truncate text-3 font-medium lg:!text-3';

/** Shared Space Overview widget title: left nav icon + `text-3` heading. */
export function OverviewSectionHeader({
  icon: Icon,
  title,
  titleId,
  actions,
}: {
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  title: string;
  titleId?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex w-full min-w-0 items-center justify-between gap-2">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Icon
          className={OVERVIEW_SECTION_HEADING_ICON}
          strokeWidth={1.5}
          aria-hidden
        />
        <h2 id={titleId} className={OVERVIEW_SECTION_TITLE}>
          {title}
        </h2>
      </div>
      {actions ?? null}
    </div>
  );
}

/**
 * Same body copy as OverviewQuiet, calendar empty, and Compass unofficial
 * prose: 14px (`text-2`), regular weight, secondary ink (`text-neutral-11`).
 */
export const OVERVIEW_MISSION_COPY =
  'min-w-0 line-clamp-2 text-2 font-normal text-neutral-11';

export function OverviewMissionCopy({
  heading,
  body,
}: {
  heading: string;
  body?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className={OVERVIEW_MISSION_COPY}>{heading}</p>
      {body ? <p className={OVERVIEW_MISSION_COPY}>{body}</p> : null}
    </div>
  );
}

export function OverviewMissionStatCard({
  href,
  icon: Icon,
  label,
  amount,
}: {
  href: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  amount: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group flex min-w-0 flex-col gap-2.5 border border-border bg-background p-3 hover:bg-foreground/[0.02] sm:p-3.5"
    >
      <div className="flex min-w-0 items-center justify-between gap-1.5">
        <span className="flex min-w-0 items-center gap-1.5">
          <Icon
            className="size-3.5 shrink-0 text-neutral-11"
            strokeWidth={1.5}
            aria-hidden
          />
          <span className="text-[11px] font-semibold uppercase leading-none tracking-[0.06em] text-neutral-11">
            {label}
          </span>
        </span>
        <ArrowUpRight
          className="size-3 shrink-0 text-neutral-11 group-hover:text-foreground"
          strokeWidth={1.5}
          aria-hidden
        />
      </div>
      <p
        className="text-[1.5rem] font-medium leading-none tabular-nums text-foreground sm:text-[1.75rem]"
        style={{ fontFamily: 'var(--font-family-heading)' }}
      >
        {amount}
      </p>
    </Link>
  );
}

export function OverviewSeeMoreButton({
  href,
  label,
  className,
}: {
  href: string;
  label: string;
  className?: string;
}) {
  return (
    <Button
      asChild
      variant="outline"
      size="sm"
      className={cn('h-7 min-h-7 shrink-0 whitespace-nowrap px-2.5', className)}
    >
      <Link href={href}>
        {label}
        <ArrowRight className="size-3.5" strokeWidth={1.5} aria-hidden />
      </Link>
    </Button>
  );
}

/** Compact empty panel for the new overview widgets. */
export function OverviewEmptyState({
  icon: Icon,
  title,
  description,
  action,
  framed = true,
  layout = 'split',
  showIcon = true,
}: {
  icon?: ComponentType<{ className?: string; strokeWidth?: number }>;
  title: string;
  description?: string;
  action?: ReactNode;
  framed?: boolean;
  /** `split` — wide main: copy left, CTA right from `sm`. `stack` — compact rail. */
  layout?: 'split' | 'stack';
  showIcon?: boolean;
}) {
  const split = layout === 'split';
  return (
    <div
      className={cn(
        'flex min-w-0',
        split
          ? 'flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6'
          : 'flex-col gap-5',
        framed && 'border border-border bg-foreground/[0.02] p-5',
      )}
    >
      <div className="min-w-0 flex-1">
        <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold leading-snug text-foreground">
          {showIcon && Icon ? (
            <Icon
              className="size-3.5 shrink-0 text-neutral-11"
              strokeWidth={1.5}
              aria-hidden
            />
          ) : null}
          <span className="min-w-0">{title}</span>
        </h3>
        {description ? (
          <p className="mt-2.5 text-xs text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
