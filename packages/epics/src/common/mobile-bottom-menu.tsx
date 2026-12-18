'use client';

import type { ComponentProps, ReactNode } from 'react';
import { Sheet, SheetContent, SheetTitle } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

type SheetContentProps = ComponentProps<typeof SheetContent>;

/**
 * Phone menu that slides up from the bottom of the screen, matching the
 * profile sheet: grabber, full width, close control, safe area.
 */
export function MobileBottomMenu({
  open,
  onOpenChange,
  closeLabel,
  title,
  testId,
  children,
  bodyClassName,
  onPointerDownOutside,
  onInteractOutside,
  onFocusOutside,
  onCloseAutoFocus,
  onOpenAutoFocus,
  onKeyDown,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  closeLabel: string;
  /** Accessible name. Visually hidden — the actions are the visible content. */
  title?: string;
  testId?: string;
  children: ReactNode;
  /** Override the scrollable body (e.g. `overflow-hidden` for nested pickers). */
  bodyClassName?: string;
  onPointerDownOutside?: SheetContentProps['onPointerDownOutside'];
  onInteractOutside?: SheetContentProps['onInteractOutside'];
  onFocusOutside?: SheetContentProps['onFocusOutside'];
  onCloseAutoFocus?: SheetContentProps['onCloseAutoFocus'];
  onOpenAutoFocus?: SheetContentProps['onOpenAutoFocus'];
  onKeyDown?: SheetContentProps['onKeyDown'];
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        closeLabel={closeLabel}
        aria-describedby={undefined}
        data-testid={testId}
        onPointerDownOutside={onPointerDownOutside}
        onInteractOutside={onInteractOutside}
        onFocusOutside={onFocusOutside}
        onCloseAutoFocus={onCloseAutoFocus}
        onOpenAutoFocus={onOpenAutoFocus}
        onKeyDown={onKeyDown}
        className={cn(
          'inset-x-0 bottom-0 flex max-h-[min(90dvh,40rem)] w-full flex-col gap-0',
          'rounded-t-2xl border-x-0 border-b-0 border-t border-border p-0 shadow-none',
          'bg-background-2 font-sans text-foreground',
          'pb-[env(safe-area-inset-bottom,0px)]',
        )}
      >
        {title ? <SheetTitle className="sr-only">{title}</SheetTitle> : null}
        <div className="flex shrink-0 justify-center pb-1 pt-2.5" aria-hidden>
          <span className="h-1 w-10 rounded-full bg-border" />
        </div>
        <div className={cn('min-h-0 flex-1 overflow-y-auto', bodyClassName)}>
          {children}
        </div>
      </SheetContent>
    </Sheet>
  );
}
