'use client';

import {
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import type { ReactNode } from 'react';

/*
 * The row controls of a layout editor: the show/hide switch and the icon
 * toggles beside it. Shared by the Space screens editor and Customize Home.
 */

/**
 * Phone silhouette that reads clearly at 16px: tall body, earpiece, home dot.
 * Lucide Smartphone is easy to miss as a generic rounded square.
 */
export function MobilePhoneMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
      <rect
        x="7"
        y="2.5"
        width="10"
        height="19"
        rx="2.25"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M10 5h4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="12" cy="18.5" r="1.1" fill="currentColor" />
    </svg>
  );
}

/** Switch with a short hover tip (aria alone does not show on mouseover). */
export function TipSwitch({
  checked,
  disabled,
  labelOn,
  labelOff,
  onCheckedChange,
}: {
  checked: boolean;
  disabled?: boolean;
  labelOn: string;
  labelOff: string;
  onCheckedChange: (checked: boolean) => void;
}) {
  const tip = checked ? labelOn : labelOff;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Switch
          checked={checked}
          disabled={disabled}
          aria-label={tip}
          title={tip}
          onCheckedChange={onCheckedChange}
        />
      </TooltipTrigger>
      <TooltipContent side="top">{tip}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Compact icon toggle that stays in the row even when the parent switch is
 * off (greyed). Active = ink; inactive = muted; unavailable = faint.
 */
export function RowOptionIcon({
  parentOn,
  active,
  disabled,
  labelActive,
  labelInactive,
  labelUnavailable,
  onActiveChange,
  children,
}: {
  parentOn: boolean;
  active: boolean;
  disabled?: boolean;
  labelActive: string;
  labelInactive: string;
  labelUnavailable: string;
  onActiveChange: (active: boolean) => void;
  children: ReactNode;
}) {
  const interactive = parentOn && !disabled;
  const tip = !parentOn
    ? labelUnavailable
    : active
    ? labelActive
    : labelInactive;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          disabled={!interactive}
          aria-pressed={parentOn ? active : undefined}
          aria-label={tip}
          title={tip}
          className={cn(
            'inline-flex size-8 shrink-0 items-center justify-center rounded-chrome transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            !parentOn && 'cursor-not-allowed text-muted-foreground/40',
            parentOn &&
              active &&
              'text-foreground hover:bg-muted/50 disabled:opacity-50',
            parentOn &&
              !active &&
              'text-muted-foreground/55 hover:bg-muted/50 hover:text-muted-foreground disabled:opacity-50',
          )}
          onClick={() => {
            if (!interactive) return;
            onActiveChange(!active);
          }}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{tip}</TooltipContent>
    </Tooltip>
  );
}
