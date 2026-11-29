import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@hypha-platform/ui-utils';

const controlClass =
  'inline-flex size-7 items-center justify-center border border-border text-foreground hover:bg-foreground/5';

type RecordPagerProps = {
  previousHref: string | null;
  nextHref: string | null;
  previousLabel: string;
  nextLabel: string;
  previousTestId?: string;
  nextTestId?: string;
};

function PagerControl({
  href,
  label,
  testId,
  direction,
}: {
  href: string | null;
  label: string;
  testId?: string;
  direction: 'previous' | 'next';
}) {
  const icon =
    direction === 'previous' ? (
      <ChevronLeft className="size-4" strokeWidth={1.25} aria-hidden />
    ) : (
      <ChevronRight className="size-4" strokeWidth={1.25} aria-hidden />
    );
  if (!href) {
    return (
      <span
        aria-disabled="true"
        aria-label={label}
        data-testid={testId}
        className={cn(controlClass, 'pointer-events-none opacity-40')}
      >
        {icon}
      </span>
    );
  }
  return (
    <Link
      href={href}
      aria-label={label}
      data-testid={testId}
      className={controlClass}
    >
      {icon}
    </Link>
  );
}

/** Previous and next, on the detail page, in the same order as the list. */
export function RecordPager({
  previousHref,
  nextHref,
  previousLabel,
  nextLabel,
  previousTestId,
  nextTestId,
}: RecordPagerProps) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      <PagerControl
        href={previousHref}
        label={previousLabel}
        testId={previousTestId}
        direction="previous"
      />
      <PagerControl
        href={nextHref}
        label={nextLabel}
        testId={nextTestId}
        direction="next"
      />
    </div>
  );
}
