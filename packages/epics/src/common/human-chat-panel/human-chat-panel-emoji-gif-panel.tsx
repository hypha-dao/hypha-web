'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';

import { HumanChatPanelEmojiMartSurface } from './human-chat-panel-emoji-mart-surface';
import { HumanChatPanelGifBrowser } from './human-chat-panel-gif-browser';

/** Same height as main's emoji-mart surface; tabs sit inside that box. */
export const EMOJI_GIF_PANEL_HEIGHT_CLASS =
  'h-[min(22.5rem,calc(100dvh-8rem),var(--radix-popover-content-available-height,22.5rem),var(--radix-dropdown-menu-content-available-height,22.5rem),var(--radix-context-menu-content-available-height,22.5rem))]';

type HumanChatPanelEmojiGifPanelProps = {
  ariaLabel: string;
  onEmojiSelect: (native: string) => void;
  onGifFile: (file: File) => void;
  className?: string;
};

/**
 * Shared Emoji | GIF surface for the composer popover and Add-reaction submenu.
 */
export function HumanChatPanelEmojiGifPanel({
  ariaLabel,
  onEmojiSelect,
  onGifFile,
  className,
}: HumanChatPanelEmojiGifPanelProps) {
  const t = useTranslations('HumanChatPanel');
  const [panel, setPanel] = useState<'emoji' | 'gif'>('emoji');

  return (
    <div
      className={cn(
        'flex w-full min-w-0 flex-col overflow-hidden',
        EMOJI_GIF_PANEL_HEIGHT_CLASS,
        className,
      )}
      data-testid="hypha-emoji-picker-panel"
    >
      <div className="min-h-0 flex-1 overflow-hidden">
        {panel === 'gif' ? (
          <HumanChatPanelGifBrowser onGifFile={onGifFile} />
        ) : (
          <HumanChatPanelEmojiMartSurface
            ariaLabel={ariaLabel}
            className="h-full max-h-full"
            onEmojiSelect={onEmojiSelect}
          />
        )}
      </div>
      <div
        role="tablist"
        aria-label={`${t('emoji')}, ${t('gifTab')}`}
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
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => setPanel('emoji')}
        >
          {t('emoji')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={panel === 'gif'}
          className={cn(
            'inline-flex h-8 items-center justify-center rounded-none border-b border-transparent bg-transparent px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground',
            panel === 'gif' && 'border-accent-9 text-foreground',
          )}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => setPanel('gif')}
        >
          {t('gifTab')}
        </button>
      </div>
    </div>
  );
}
