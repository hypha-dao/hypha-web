'use client';

import { useEffect, useRef, useState } from 'react';
import { Smile } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Popover, PopoverContent, PopoverTrigger } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { HumanChatPanelEmojiMartSurface } from './human-chat-panel-emoji-mart-surface';
import { HumanChatPanelGifBrowser } from './human-chat-panel-gif-browser';

type HumanChatPanelEmojiPickerProps = {
  children: React.ReactNode;
  /** Called when user selects an emoji (native string). */
  onEmojiSelect: (native: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Accessible label for the picker surface (composer vs message react). */
  ariaLabel: string;
  align?: 'start' | 'center' | 'end';
  /** Composer and hover-react sit at the bottom of the panel — open upward. */
  side?: 'top' | 'bottom' | 'left' | 'right';
  /** Additional class on trigger wrapper */
  className?: string;
  /**
   * When false, outside clicks reach other controls (e.g. switching from attach
   * menu to emoji in one click). Defaults to true for message reaction pickers.
   */
  modal?: boolean;
  /**
   * Composer only. When set, the panel has an Emoji | GIF switch and a chosen
   * GIF is handed back as a file to attach.
   */
  onGifFile?: (file: File) => void;
};

export function HumanChatPanelEmojiPicker({
  children,
  onEmojiSelect,
  open,
  onOpenChange,
  ariaLabel,
  align = 'end',
  side = 'top',
  className,
  modal = true,
  onGifFile,
}: HumanChatPanelEmojiPickerProps) {
  const t = useTranslations('HumanChatPanel');
  const triggerWrapRef = useRef<HTMLDivElement>(null);
  const [boundary, setBoundary] = useState<Element | null>(null);
  const [panel, setPanel] = useState<'emoji' | 'gif'>('emoji');
  const gifsEnabled = typeof onGifFile === 'function';

  useEffect(() => {
    if (!open) setPanel('emoji');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const node = triggerWrapRef.current?.closest(
      '[data-hypha-chat-panel], [data-testid="e2e-emoji-chat"], [data-sidebar="sidebar"]',
    );
    setBoundary(node ?? null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      onOpenChange(false);
    };
    // window capture runs before the Sheet's document capture listener.
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onOpenChange]);

  return (
    <Popover modal={modal} open={open} onOpenChange={onOpenChange}>
      <div ref={triggerWrapRef} className={cn('inline-flex', className)}>
        <PopoverTrigger asChild className="inline-flex">
          {children}
        </PopoverTrigger>
      </div>
      <PopoverContent
        align={align}
        side={side}
        sideOffset={8}
        collisionPadding={12}
        collisionBoundary={boundary ?? undefined}
        container={boundary instanceof HTMLElement ? boundary : undefined}
        data-testid="hypha-emoji-picker-panel"
        className="pointer-events-auto z-[100] w-[min(22rem,var(--radix-popover-content-available-width),calc(100vw-2rem))] max-w-[min(22rem,var(--radix-popover-content-available-width),calc(100vw-2rem))] overflow-x-hidden overflow-hidden border-border p-0 shadow-lg"
        aria-label={ariaLabel}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onOpenChange(false);
        }}
        onPointerDownOutside={(event) => {
          const path = event.detail.originalEvent.composedPath();
          if (
            path.some(
              (node) =>
                node instanceof Element &&
                (node.tagName === 'EM-EMOJI-PICKER' ||
                  Boolean(node.closest?.('[data-hypha-emoji-picker]'))),
            )
          ) {
            event.preventDefault();
          }
        }}
        onInteractOutside={(event) => {
          const path = event.detail.originalEvent.composedPath();
          if (
            path.some(
              (node) =>
                node instanceof Element &&
                (node.tagName === 'EM-EMOJI-PICKER' ||
                  Boolean(node.closest?.('[data-hypha-emoji-picker]'))),
            )
          ) {
            event.preventDefault();
          }
        }}
        onWheel={(event) => event.stopPropagation()}
      >
        {panel === 'gif' && gifsEnabled && onGifFile ? (
          <HumanChatPanelGifBrowser
            onGifFile={(file) => {
              onGifFile(file);
              onOpenChange(false);
            }}
          />
        ) : (
          <HumanChatPanelEmojiMartSurface
            ariaLabel={ariaLabel}
            onEmojiSelect={(native) => {
              onEmojiSelect(native);
              onOpenChange(false);
            }}
          />
        )}
        {gifsEnabled ? (
          <div className="flex justify-center border-t border-border bg-popover px-3 py-2">
            <div
              role="tablist"
              aria-label={`${t('emoji')}, ${t('gifTab')}`}
              className="inline-flex rounded-full bg-muted p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={panel === 'emoji'}
                className={cn(
                  'inline-flex h-8 items-center justify-center rounded-full px-4 text-muted-foreground',
                  panel === 'emoji' &&
                    'bg-background text-foreground shadow-sm',
                )}
                onClick={() => setPanel('emoji')}
              >
                <Smile className="h-4 w-4" strokeWidth={2} aria-hidden />
                <span className="sr-only">{t('emoji')}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={panel === 'gif'}
                className={cn(
                  'inline-flex h-8 items-center justify-center rounded-full px-4 text-xs font-semibold tracking-wide text-muted-foreground',
                  panel === 'gif' && 'bg-background text-foreground shadow-sm',
                )}
                onClick={() => setPanel('gif')}
              >
                {t('gifTab')}
              </button>
            </div>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
