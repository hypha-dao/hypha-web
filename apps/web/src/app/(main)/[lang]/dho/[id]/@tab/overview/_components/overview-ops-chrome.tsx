import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import type { ComponentType, ReactNode } from 'react';

export function OverviewQuiet({ children }: { children: ReactNode }) {
  return <p className="text-2 text-neutral-11">{children}</p>;
}

export function OverviewRowsSkeleton({ rows = 3 }: { rows?: number }) {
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

export const OVERVIEW_HEADER_ICON = 'size-3.5 shrink-0 text-neutral-11';

export const OVERVIEW_CARD_TITLE =
  'min-w-0 truncate text-base font-semibold leading-snug text-foreground';

export const OVERVIEW_SECTION_TITLE =
  'craft-page-title min-w-0 flex-1 whitespace-nowrap text-base font-semibold leading-snug sm:text-lg';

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

/** Compact empty panel for the five new overview widgets. */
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
