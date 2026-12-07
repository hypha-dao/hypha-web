'use client';

import type React from 'react';
import { ListFilter } from 'lucide-react';
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

const FILTER_LABEL_CLASS =
  'text-1 font-medium uppercase tracking-[0.12em] text-muted-foreground';

/**
 * A nested multiselect is portaled outside this panel. Keep the panel open
 * while that list is in use, and close it for a press on the page.
 */
function keepNestedMenuOpen(event: {
  target: EventTarget | null;
  preventDefault: () => void;
}) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest('[data-radix-popper-content-wrapper]')) {
    event.preventDefault();
  }
}

export function FeedFilterMenu({
  label,
  active = false,
  testId,
  children,
}: {
  label: string;
  active?: boolean;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          colorVariant="neutral"
          aria-label={label}
          data-testid={testId}
          className={cn(
            'h-10 w-10 min-h-10 min-w-10 shrink-0 gap-0 p-0',
            active && 'border-foreground bg-foreground/5',
          )}
        >
          <ListFilter className="size-4" strokeWidth={1.75} aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        className="w-[min(20rem,calc(100vw-2rem))] rounded-none border-border bg-background p-3 text-foreground shadow-none"
        onInteractOutside={keepNestedMenuOpen}
        onFocusOutside={keepNestedMenuOpen}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

export function FeedFilterMenuLabel({
  children,
}: {
  children: React.ReactNode;
}) {
  return <span className={FILTER_LABEL_CLASS}>{children}</span>;
}
