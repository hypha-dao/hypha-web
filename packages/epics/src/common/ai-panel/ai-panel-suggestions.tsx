'use client';

import { Hash } from 'lucide-react';
import { cn } from '@hypha-platform/ui-utils';

export type AiPanelSuggestionItem = {
  id: string;
  /** Full prompt sent to the chat when selected. */
  prompt: string;
  /** Short label for compact tag chips above the composer. */
  tagLabel: string;
};

type AiPanelSuggestionsProps = {
  items: readonly AiPanelSuggestionItem[];
  onSelect: (prompt: string) => void;
  variant?: 'cards' | 'tags';
  /**
   * Page embed padding above the composer. Does not change chip flow —
   * use `chipLayout` for scroll vs wrap.
   */
  wrap?: boolean;
  /**
   * `scroll` — one horizontal row (composer chips).
   * `wrap` — wrapping tag cloud (welcome empty state on mobile).
   */
  chipLayout?: 'scroll' | 'wrap';
};

export function AiPanelSuggestions({
  items,
  onSelect,
  variant = 'cards',
  wrap = false,
  chipLayout = 'scroll',
}: AiPanelSuggestionsProps) {
  if (items.length === 0) return null;

  if (variant === 'tags') {
    const wrapping = chipLayout === 'wrap';
    return (
      <div
        className={cn(
          'bg-transparent',
          // Page embed: same chip→composer gap as overview (`pb-2`).
          wrap ? 'px-4 pt-1.5 pb-2' : wrapping ? 'pt-1' : 'px-6 pt-2 pb-1',
        )}
        data-testid="ai-panel-suggestion-tags"
      >
        <div
          className={cn(
            'flex gap-1.5',
            wrapping
              ? 'flex-wrap'
              : 'narrow-scrollbar flex-nowrap overflow-x-auto',
          )}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              title={item.prompt}
              onClick={() => onSelect(item.prompt)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1 rounded-none border border-border/60 bg-transparent px-2 py-1 text-[11px] font-medium leading-none text-foreground',
                'hover:border-foreground/40 hover:bg-foreground/5',
                wrapping ? 'max-w-full' : 'max-w-[11rem]',
              )}
            >
              <Hash
                className="size-3 shrink-0 text-muted-foreground"
                strokeWidth={2}
                aria-hidden
              />
              <span className={cn('min-w-0', !wrapping && 'truncate')}>
                {item.tagLabel}
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className="grid grid-cols-1 gap-2 pt-3 sm:grid-cols-2"
      data-testid="ai-panel-suggestion-cards"
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelect(item.prompt)}
          className="inline-flex items-center border border-border bg-transparent px-3 py-2.5 text-left text-[13px] leading-snug text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
        >
          {item.prompt}
        </button>
      ))}
    </div>
  );
}
