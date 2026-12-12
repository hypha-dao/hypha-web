import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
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
        padding && 'p-6',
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
    <Button asChild variant="outline" size="sm" className="h-8 shrink-0 px-3">
      <Link href={href}>
        {label}
        <ArrowRight className="size-3.5" strokeWidth={1.5} aria-hidden />
      </Link>
    </Button>
  );
}
