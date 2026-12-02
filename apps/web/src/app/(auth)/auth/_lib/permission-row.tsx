'use client';

import * as React from 'react';
import { Check } from 'lucide-react';
import { cn } from '@hypha-platform/ui-utils';

/**
 * One permission the person turns on or off, as a whole tile (the same selection pattern as
 * `ChoiceTile`): the tick on the left, a one-line title with its tag, and a short plain list of what
 * it covers under it. `aside` (the "Details" link) sits on the title line at the right end, outside
 * the tile's button, so opening it never selects anything. The title never wraps; the tag drops to
 * its own line when there is no room beside it.
 */
export function PermissionRow({
  checked,
  onCheckedChange,
  disabled = false,
  title,
  badge,
  covers,
  aside,
  warn = false,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  title: string;
  badge?: React.ReactNode;
  covers?: string | null;
  aside?: React.ReactNode;
  /** The aside carries a warning mark: more room is kept for it. */
  warn?: boolean;
}) {
  return (
    <div
      className={cn(
        'relative border transition-colors',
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
        className="flex w-full min-w-0 items-start gap-3 px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed"
      >
        <span
          aria-hidden
          className={cn(
            'mt-[3px] flex size-[18px] shrink-0 items-center justify-center rounded-full border transition-colors',
            checked
              ? 'border-foreground bg-foreground text-background'
              : 'border-neutral-8',
          )}
        >
          {checked ? <Check className="size-3" strokeWidth={2.5} /> : null}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            className={cn(
              'flex flex-wrap items-center gap-x-2 gap-y-1',
              aside && (warn ? 'pr-20' : 'pr-14'),
            )}
          >
            <span
              className={cn(
                'text-3 font-medium text-foreground',
                covers && 'whitespace-nowrap',
              )}
            >
              {title}
            </span>
            {badge ? <span className="shrink-0">{badge}</span> : null}
          </span>
          {covers ? (
            <span className="text-2 leading-snug text-neutral-11">
              {covers}
            </span>
          ) : null}
        </span>
      </button>
      {aside ? <div className="absolute right-1.5 top-2">{aside}</div> : null}
    </div>
  );
}
