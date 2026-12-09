'use client';

import { Loader2 } from 'lucide-react';
import { Button } from '@hypha-platform/ui';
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

/** Failed telemetry: copy plus a retry, never example charts labelled live. */
export function EnergyTelemetryRetry({
  label,
  retryLabel,
  onRetry,
}: {
  label: string;
  retryLabel: string;
  onRetry: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="alert">
      <p className="m-0 text-[12px] leading-snug text-muted-foreground">
        {label}
      </p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {retryLabel}
      </Button>
    </div>
  );
}
