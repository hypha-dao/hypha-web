'use client';

import React from 'react';
import { ListFilter } from 'lucide-react';
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  useIsMobile,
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
  if (
    target.closest(
      [
        '[data-radix-popper-content-wrapper]',
        '[data-radix-dialog-content]',
        '[data-radix-popover-content]',
        '[role="listbox"]',
        '[cmdk-root]',
        '[cmdk-list]',
      ].join(', '),
    )
  ) {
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
  const isMobile = useIsMobile() ?? false;
  const [open, setOpen] = React.useState(false);

  const trigger = (
    <Button
      type="button"
      variant="outline"
      colorVariant="neutral"
      aria-label={label}
      aria-expanded={open}
      data-testid={testId}
      data-active={active ? 'true' : undefined}
      className={cn(
        'relative h-10 w-10 min-h-10 min-w-10 shrink-0 gap-0 p-0',
        active && 'border-foreground bg-foreground/5',
      )}
    >
      <ListFilter className="size-4" strokeWidth={1.75} aria-hidden />
      {active ? (
        <span
          data-testid={`${testId}-active`}
          className="absolute right-1.5 top-1.5 size-2 rounded-full bg-foreground"
          aria-hidden
        />
      ) : null}
    </Button>
  );

  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <Button
          type="button"
          variant="outline"
          colorVariant="neutral"
          aria-label={label}
          aria-expanded={open}
          data-testid={testId}
          data-active={active ? 'true' : undefined}
          className={cn(
            'relative h-10 w-10 min-h-10 min-w-10 shrink-0 gap-0 p-0',
            active && 'border-foreground bg-foreground/5',
          )}
          onClick={() => setOpen(true)}
        >
          <ListFilter className="size-4" strokeWidth={1.75} aria-hidden />
          {active ? (
            <span
              data-testid={`${testId}-active`}
              className="absolute right-1.5 top-1.5 size-2 rounded-full bg-foreground"
              aria-hidden
            />
          ) : null}
        </Button>
        <SheetContent
          side="bottom"
          showClose
          closeLabel={label}
          aria-describedby={undefined}
          data-feed-filter-sheet=""
          className="flex w-full max-w-none max-h-[85dvh] flex-col gap-0 overflow-x-hidden rounded-none border-border bg-background p-0 text-foreground shadow-none inset-x-0"
          onInteractOutside={keepNestedMenuOpen}
          onPointerDownOutside={keepNestedMenuOpen}
          onFocusOutside={keepNestedMenuOpen}
        >
          <SheetHeader className="shrink-0 border-b border-border px-4 py-3 pe-12 text-left">
            <SheetTitle className="text-2 font-medium uppercase tracking-[0.12em]">
              {label}
            </SheetTitle>
          </SheetHeader>
          <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {children}
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        className="w-[min(20rem,calc(100vw-2rem))] rounded-none border-border bg-background p-3 text-foreground shadow-none"
        onInteractOutside={keepNestedMenuOpen}
        onPointerDownOutside={keepNestedMenuOpen}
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
