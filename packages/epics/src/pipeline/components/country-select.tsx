'use client';

import React from 'react';
import { Check, Search } from 'lucide-react';
import { ChevronDownIcon } from '@radix-ui/themes';
import {
  countryDisplayName,
  listPipelineCountries,
} from '@hypha-platform/core/client';
import {
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useLocale } from 'next-intl';
import { CountryFlag } from './country-flag';

/** Match `@hypha-platform/ui` SelectTrigger sizing/look. */
const TRIGGER_CLASS =
  'flex h-10 w-full items-center justify-between rounded-none border border-border bg-neutral-1 px-3 py-2 text-2 font-normal focus:outline-none focus-visible:border-foreground focus-visible:outline-none data-[state=open]:border-foreground disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer';

type CountryOption = {
  code: string;
  name: string;
  searchText: string;
};

type CountrySelectProps = {
  value: string | null;
  onChange: (code: string | null) => void;
  countryFocus?: string[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyListMessage?: string;
  noneLabel?: string;
  allowNone?: boolean;
  disabled?: boolean;
  className?: string;
  /**
   * Prefer `false` inside a modal Dialog and pass `portalContainer` so the
   * menu portals into the dialog (body has `pointer-events: none`).
   */
  popoverModal?: boolean;
  /** Portal target — set to the open Dialog content when used inside one. */
  portalContainer?: HTMLElement | null;
};

export function CountrySelect({
  value,
  onChange,
  countryFocus,
  placeholder = 'Select country',
  searchPlaceholder = 'Search countries…',
  emptyListMessage = 'No countries found.',
  noneLabel = 'No country',
  allowNone = true,
  disabled = false,
  className,
  popoverModal = true,
  portalContainer,
}: CountrySelectProps) {
  const locale = useLocale();
  const [open, setOpen] = React.useState(false);
  const [searchTerm, setSearchTerm] = React.useState('');
  const searchInputRef = React.useRef<HTMLInputElement>(null);

  const options = React.useMemo(() => {
    const allow = new Set(
      (countryFocus ?? []).map((c) => c.toUpperCase()).filter(Boolean),
    );
    const rows: CountryOption[] = [];
    for (const country of listPipelineCountries(locale)) {
      if (allow.size && !allow.has(country.code)) continue;
      rows.push({
        code: country.code,
        name: country.name,
        searchText: `${country.name} ${country.code}`.toLowerCase(),
      });
    }
    return rows;
  }, [countryFocus, locale]);

  const filtered = React.useMemo(() => {
    if (!searchTerm.trim()) return options;
    const term = searchTerm.toLowerCase();
    return options.filter((option) => option.searchText.includes(term));
  }, [options, searchTerm]);

  const selected =
    options.find((option) => option.code === value) ??
    (value
      ? {
          code: value,
          name: countryDisplayName(value, locale),
          searchText: '',
        }
      : null);

  const select = React.useCallback(
    (code: string | null) => {
      if (disabled) return;
      onChange(code);
      setOpen(false);
      setSearchTerm('');
    },
    [disabled, onChange],
  );

  const onOptionPointerDown = (
    event: React.PointerEvent,
    code: string | null,
  ) => {
    // Commit on pointerdown so Dialog/DismissableLayer cannot swallow the click.
    event.preventDefault();
    event.stopPropagation();
    select(code);
  };

  // Keyboard activation (Enter/Space) fires `click`, not `pointerdown`.
  const onOptionKeyDown = (event: React.KeyboardEvent, code: string | null) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      select(code);
    }
  };

  return (
    <Popover
      modal={popoverModal}
      open={open && !disabled}
      onOpenChange={(next) => {
        if (disabled) return;
        setOpen(next);
        if (!next) setSearchTerm('');
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open && !disabled}
          disabled={disabled}
          className={cn(TRIGGER_CLASS, className)}
        >
          <span className="flex min-w-0 items-center gap-2 truncate text-left">
            {selected ? (
              <>
                <CountryFlag
                  code={selected.code}
                  className="h-3 w-[1.125rem] shrink-0"
                  title={selected.name}
                />
                <span className="truncate">{selected.name}</span>
              </>
            ) : (
              placeholder
            )}
          </span>
          <span className="w-2 shrink-0">
            <ChevronDownIcon className="size-2" />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="z-[200] w-[var(--radix-popover-trigger-width)] min-w-[12rem] p-0"
        align="start"
        container={portalContainer ?? undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          requestAnimationFrame(() => searchInputRef.current?.focus());
        }}
        onPointerDownOutside={(event) => {
          // Keep open when interacting with nested portaled UI; otherwise default close.
          const target = event.target as HTMLElement | null;
          if (target?.closest('[data-pipeline-select-content="true"]')) {
            event.preventDefault();
          }
        }}
      >
        <div
          data-pipeline-select-content="true"
          className="flex flex-col"
          onPointerDown={(event) => event.stopPropagation()}
        >
          <div className="flex items-center gap-2 border-b border-neutral-5 px-2 py-1.5">
            <Search className="size-3.5 shrink-0 text-neutral-10" />
            <Input
              ref={searchInputRef}
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder={searchPlaceholder}
              className="h-6 border-0 bg-transparent px-0 text-2 shadow-none focus-visible:ring-0"
              disabled={disabled}
              autoComplete="off"
              onKeyDown={(event) => {
                // Let Escape reach the popover so it can close; contain the rest.
                if (event.key !== 'Escape') event.stopPropagation();
              }}
            />
          </div>
          <div className="max-h-60 overflow-y-auto p-1">
            {allowNone ? (
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-2 hover:bg-accent-3"
                onPointerDown={(event) => onOptionPointerDown(event, null)}
                onKeyDown={(event) => onOptionKeyDown(event, null)}
              >
                <span className="flex-1 truncate">{noneLabel}</span>
                <Check
                  className={cn(
                    'ml-auto size-3.5',
                    !value ? 'opacity-100' : 'opacity-0',
                  )}
                />
              </button>
            ) : null}

            {filtered.length === 0 ? (
              <p className="px-2 py-3 text-2 text-neutral-11">
                {emptyListMessage}
              </p>
            ) : (
              filtered.map((option) => {
                const isSelected = value === option.code;
                return (
                  <button
                    key={option.code}
                    type="button"
                    className={cn(
                      'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-2 hover:bg-accent-3',
                      isSelected && 'bg-accent-3/60',
                    )}
                    onPointerDown={(event) =>
                      onOptionPointerDown(event, option.code)
                    }
                    onKeyDown={(event) => onOptionKeyDown(event, option.code)}
                  >
                    <CountryFlag
                      code={option.code}
                      className="h-3 w-[1.125rem] shrink-0"
                      title={option.name}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {option.name}
                    </span>
                    <span className="shrink-0 text-1 text-neutral-10">
                      {option.code}
                    </span>
                    <Check
                      className={cn(
                        'ml-auto size-3.5',
                        isSelected ? 'opacity-100' : 'opacity-0',
                      )}
                    />
                  </button>
                );
              })
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
