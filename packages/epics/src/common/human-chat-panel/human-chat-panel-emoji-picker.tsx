'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  useIsMobile,
  usePrefersCoarsePointer,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { MobileBottomMenu } from '../mobile-bottom-menu';
import { HumanChatPanelEmojiMartSurface } from './human-chat-panel-emoji-mart-surface';
import { HumanChatPanelGifBrowser } from './human-chat-panel-gif-browser';
import { touchComposerFromViewportFlags } from './touch-composer-flags';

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
   * Composer only. When set, the panel has an Emoji | GIF tab and a chosen
   * GIF is handed back as a file to attach.
   */
  onGifFile?: (file: File) => void;
};

function EmojiGifTabList({
  panel,
  onPanelChange,
  emojiLabel,
  gifLabel,
}: {
  panel: 'emoji' | 'gif';
  onPanelChange: (panel: 'emoji' | 'gif') => void;
  emojiLabel: string;
  gifLabel: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={`${emojiLabel}, ${gifLabel}`}
      className="flex h-8 shrink-0 items-center gap-0.5 border-t border-border bg-popover px-2"
    >
      <button
        type="button"
        role="tab"
        aria-selected={panel === 'emoji'}
        className={cn(
          'inline-flex h-8 items-center justify-center rounded-none border-b border-transparent bg-transparent px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground',
          panel === 'emoji' && 'border-accent-9 text-foreground',
        )}
        onClick={() => onPanelChange('emoji')}
      >
        {emojiLabel}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={panel === 'gif'}
        className={cn(
          'inline-flex h-8 items-center justify-center rounded-none border-b border-transparent bg-transparent px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground',
          panel === 'gif' && 'border-accent-9 text-foreground',
        )}
        onClick={() => onPanelChange('gif')}
      >
        {gifLabel}
      </button>
    </div>
  );
}

function EmojiPickerBody({
  ariaLabel,
  panel,
  gifsEnabled,
  onGifFile,
  onEmojiSelect,
  onClose,
  fillHeight,
}: {
  ariaLabel: string;
  panel: 'emoji' | 'gif';
  gifsEnabled: boolean;
  onGifFile?: (file: File) => void;
  onEmojiSelect: (native: string) => void;
  onClose: () => void;
  /** Stretch to the sheet/popover body instead of a fixed rem height. */
  fillHeight?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex min-h-0 flex-1 flex-col overflow-hidden',
        fillHeight && 'h-[min(70dvh,32rem)]',
      )}
    >
      <div className="min-h-0 flex-1 overflow-hidden">
        {panel === 'gif' && gifsEnabled && onGifFile ? (
          <HumanChatPanelGifBrowser
            onGifFile={(file) => {
              onGifFile(file);
              onClose();
            }}
          />
        ) : (
          <HumanChatPanelEmojiMartSurface
            ariaLabel={ariaLabel}
            className={
              gifsEnabled || fillHeight ? 'h-full max-h-full' : undefined
            }
            onEmojiSelect={(native) => {
              onEmojiSelect(native);
              onClose();
            }}
          />
        )}
      </div>
    </div>
  );
}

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
  const tCommon = useTranslations('Common');
  const triggerWrapRef = useRef<HTMLDivElement>(null);
  const [boundary, setBoundary] = useState<Element | null>(null);
  const [panel, setPanel] = useState<'emoji' | 'gif'>('emoji');
  const gifsEnabled = typeof onGifFile === 'function';
  const isMobile = useIsMobile();
  const prefersCoarsePointer = usePrefersCoarsePointer();
  /**
   * Bottom sheet on real touch *or* phone-width preview. Width alone does not
   * drive the rest of the touch composer (Enter-to-send, etc.), but the emoji
   * picker should slide up in DevTools phone mode without needing coarse-pointer
   * emulation.
   */
  const useBottomSheet =
    touchComposerFromViewportFlags(isMobile, prefersCoarsePointer) ||
    (isMobile ?? false);

  useEffect(() => {
    if (!open) setPanel('emoji');
  }, [open]);

  useEffect(() => {
    if (!open || useBottomSheet) return;
    const node = triggerWrapRef.current?.closest(
      '[data-hypha-chat-panel], [data-testid="e2e-emoji-chat"], [data-sidebar="sidebar"]',
    );
    setBoundary(node ?? null);
  }, [open, useBottomSheet]);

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

  const close = () => onOpenChange(false);

  const tabList = gifsEnabled ? (
    <EmojiGifTabList
      panel={panel}
      onPanelChange={setPanel}
      emojiLabel={t('emoji')}
      gifLabel={t('gifTab')}
    />
  ) : null;

  if (useBottomSheet) {
    return (
      <>
        <div
          ref={triggerWrapRef}
          className={cn('inline-flex', className)}
          onClick={() => onOpenChange(!open)}
        >
          {children}
        </div>
        <MobileBottomMenu
          open={open}
          onOpenChange={onOpenChange}
          closeLabel={tCommon('close')}
          title={ariaLabel}
          testId="hypha-emoji-picker-panel"
          bodyClassName="flex flex-col overflow-hidden"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <EmojiPickerBody
            ariaLabel={ariaLabel}
            panel={panel}
            gifsEnabled={gifsEnabled}
            onGifFile={onGifFile}
            onEmojiSelect={onEmojiSelect}
            onClose={close}
            fillHeight
          />
          {tabList}
        </MobileBottomMenu>
      </>
    );
  }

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
        className="pointer-events-auto z-[100] flex max-h-[var(--radix-popover-content-available-height)] w-[min(22rem,var(--radix-popover-content-available-width),calc(100vw-2rem))] max-w-[min(22rem,var(--radix-popover-content-available-width),calc(100vw-2rem))] flex-col overflow-x-hidden overflow-hidden border-border p-0 shadow-lg"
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
        <EmojiPickerBody
          ariaLabel={ariaLabel}
          panel={panel}
          gifsEnabled={gifsEnabled}
          onGifFile={onGifFile}
          onEmojiSelect={onEmojiSelect}
          onClose={close}
        />
        {tabList}
      </PopoverContent>
    </Popover>
  );
}
