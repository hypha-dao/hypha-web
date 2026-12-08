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
   * Page embed padding. Tags always stay one horizontal row (scroll sideways)
   * so they read as chips, not a stack of buttons on phones.
   */
  wrap?: boolean;
};

export function AiPanelSuggestions({
  items,
  onSelect,
  variant = 'cards',
  wrap = false,
}: AiPanelSuggestionsProps) {
  if (items.length === 0) return null;

  if (variant === 'tags') {
    return (
      <div
        className={cn(
          'bg-transparent',
          wrap ? 'px-4 pt-1.5 pb-1.5' : 'px-6 pt-2 pb-1',
        )}
        data-testid="ai-panel-suggestion-tags"
      >
        <div className="narrow-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              title={item.prompt}
              onClick={() => onSelect(item.prompt)}
              className={cn(
                'inline-flex max-w-[11rem] shrink-0 items-center gap-1 rounded-none border border-border/70 bg-transparent px-2 py-1 text-[11px] font-medium leading-none text-foreground',
                'hover:border-foreground/40 hover:bg-foreground/5',
              )}
            >
              <Hash
                className="size-3 shrink-0 text-muted-foreground"
                strokeWidth={2}
                aria-hidden
              />
              <span className="min-w-0 truncate">{item.tagLabel}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className="grid grid-cols-1 gap-2 pt-3"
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
