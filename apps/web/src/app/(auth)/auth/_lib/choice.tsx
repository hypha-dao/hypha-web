'use client';

import * as React from 'react';
import { Check } from 'lucide-react';
import { cn } from '@hypha-platform/ui-utils';

/**
 * A choice the person turns on or off, as a whole tile (the platform's selection pattern: a
 * bordered tile, the selected one outlined in the foreground colour), with a check mark that makes
 * the state readable at a glance. Used for the permissions and for the spaces, so both read the
 * same way. `aside` (an (i)) sits outside the tile's button.
 */
export function ChoiceTile({
  checked,
  onCheckedChange,
  disabled = false,
  children,
  aside,
  compact = false,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  children: React.ReactNode;
  aside?: React.ReactNode;
  /** Tighter rows for long lists (the spaces). */
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex items-center border transition-colors',
        checked ? 'border-foreground bg-background-2' : 'border-border',
        disabled ? 'opacity-50' : !checked && 'hover:border-neutral-8',
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed',
          compact ? 'px-2.5 py-1.5' : 'px-3 py-2.5',
        )}
      >
        <span
          aria-hidden
          className={cn(
            'flex size-[18px] shrink-0 items-center justify-center rounded-full border transition-colors',
            checked
              ? 'border-foreground bg-foreground text-background'
              : 'border-neutral-8',
          )}
        >
          {checked ? <Check className="size-3" strokeWidth={2.5} /> : null}
        </span>
        <span className="min-w-0 flex-1">{children}</span>
      </button>
      {aside ? <div className="pr-1.5">{aside}</div> : null}
    </div>
  );
}
