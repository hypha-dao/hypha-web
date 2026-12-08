'use client';

import { Loader2 } from 'lucide-react';
import { cn } from '@hypha-platform/ui-utils';

/** Status line that reads as “in progress” — spinner + soft pulse on the copy. */
export function EnergyLoadingStatus({
  label,
  className,
}: {
  label: string;
  className?: string;
}) {
  return (
    <p
      className={cn(
        'm-0 inline-flex items-center gap-2 text-[12px] leading-snug text-muted-foreground',
        className,
      )}
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <Loader2
        className="size-3.5 shrink-0 animate-spin text-muted-foreground"
        strokeWidth={2}
        aria-hidden
      />
      <span className="animate-pulse">{label}</span>
    </p>
  );
}
