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
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  framed?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col items-start gap-3.5',
        framed &&
          'border border-border bg-foreground/[0.02] px-3.5 py-4 sm:px-4 sm:py-5',
      )}
    >
      <div className="grid size-9 shrink-0 place-items-center border border-border bg-background text-muted-foreground sm:size-10">
        <Icon className="size-3.5 sm:size-4" strokeWidth={1.25} aria-hidden />
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <h3 className="craft-page-title text-[17px] font-medium leading-snug">
          {title}
        </h3>
        {description ? (
          <p className="craft-meta max-w-[36ch] text-pretty leading-relaxed">
            {description}
          </p>
        ) : null}
      </div>
      {action ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {action}
        </div>
      ) : null}
    </div>
  );
}
