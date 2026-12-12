import Link from 'next/link';
import { ArrowRight, type LucideIcon } from 'lucide-react';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import type { ReactNode } from 'react';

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
        padding && 'p-4 sm:p-6',
        className,
      )}
    >
      {children}
    </section>
  );
}

export function OverviewSeeMoreButton({
  href,
  label,
}: {
  href: string;
  label: string;
}) {
  return (
    <Button
      asChild
      variant="outline"
      size="sm"
      className="h-7 min-h-7 shrink-0 whitespace-nowrap px-2.5"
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
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  framed?: boolean;
  /** `split` — wide main: copy left, CTA right from `sm`. `stack` — compact rail. */
  layout?: 'split' | 'stack';
}) {
  const split = layout === 'split';
  return (
    <div
      className={cn(
        'flex min-w-0',
        split
          ? 'flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6'
          : 'flex-col gap-2',
        framed && 'border border-border bg-foreground/[0.02] p-4',
      )}
    >
      <div className="min-w-0 flex-1">
        <h3 className="craft-page-title flex min-w-0 items-center gap-2 text-[17px] font-medium leading-snug">
          <Icon
            className="size-3.5 shrink-0 text-neutral-11"
            strokeWidth={1.5}
            aria-hidden
          />
          <span className="min-w-0">{title}</span>
        </h3>
        {description ? (
          <p className="craft-meta mt-1 text-pretty leading-relaxed">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
