'use client';

import * as React from 'react';
import { Check, Search } from 'lucide-react';
import { ChevronDownIcon } from '@radix-ui/themes';
import { cn } from '@hypha-platform/ui-utils';
import { Button } from './button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from './command';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { Label } from './label';

type Option = {
  value: string;
  label: string;
  searchText?: string;
  [key: string]: any;
};

type ComboboxProps = {
  options: Option[];
  placeholder?: string;
  searchPlaceholder?: string;
  onChange?: (value: string) => void;
  renderOption?: (option: Option) => React.ReactNode;
  renderValue?: (option: Option | undefined) => React.ReactNode;
  initialValue?: string;
  allowEmptyChoice?: boolean;
  className?: string;
  disabled?: boolean;
  emptyListMessage?: string;
  /**
   * Keep true (the default) when the combobox is inside a modal dialog.
   * A modal popover owns focus so the portaled search input can be typed in;
   * `false` leaves the dialog FocusScope active, which steals focus back.
   */
  popoverModal?: boolean;
  triggerVariant?: React.ComponentProps<typeof Button>['variant'];
};

export const COMBOBOX_TITLE = '===';
export const COMBOBOX_DELIMITER = '---';

export function Combobox({
  options,
  placeholder = '',
  searchPlaceholder = 'Search...',
  onChange,
  renderOption,
  renderValue,
  initialValue = '',
  allowEmptyChoice = true,
  className,
  disabled = false,
  emptyListMessage = 'No options found.',
  popoverModal = true,
  triggerVariant = 'outline',
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [value, setValue] = React.useState(initialValue);
  const [searchTerm, setSearchTerm] = React.useState('');
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    setValue(initialValue);
  }, [initialValue]);

  const selectedOption = options.find((option) => option.value === value);

  const filteredOptions = React.useMemo(() => {
    if (!searchTerm) return options;
    const term = searchTerm.toLowerCase();
    return options.filter((option) => {
      const haystack = (option.searchText ?? option.label ?? '').toLowerCase();
      return haystack.includes(term);
    });
  }, [options, searchTerm]);

  const closeMenu = React.useCallback(() => {
    setOpen(false);
    setSearchTerm('');
  }, []);

  const handleSelect = (currentValue: string) => {
    if (disabled) return;
    const isSameSelection = currentValue === value;
    const newValue = allowEmptyChoice && isSameSelection ? '' : currentValue;
    if (newValue !== value) {
      setValue(newValue);
      onChange?.(newValue);
    }
    closeMenu();
  };

  // A modal popover inside a modal dialog shares one body pointer-events
  // lock. Escape that dismisses both in the same key leaves that lock on.
  // Close only the menu here, before the dialog's document listener runs.
  React.useEffect(() => {
    if (!open || disabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [closeMenu, disabled, open]);

  return (
    <Popover
      modal={popoverModal}
      open={open && !disabled}
      onOpenChange={(isOpen) => {
        if (disabled) return;
        setOpen(isOpen);
        if (!isOpen) setSearchTerm('');
      }}
    >
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef}
          variant={triggerVariant}
          colorVariant="neutral"
          role="combobox"
          aria-expanded={open && !disabled}
          className={cn(
            'w-full text-2 md:w-72 justify-between py-2 font-normal',
            disabled && 'pointer-events-none opacity-50',
            className,
          )}
          disabled={disabled}
        >
          <div className="flex items-center gap-2 truncate">
            {renderValue
              ? renderValue(selectedOption)
              : selectedOption?.label || placeholder}
          </div>
          <ChevronDownIcon className="size-2" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        data-hypha-combobox-content=""
        className="pointer-events-auto z-[200] w-full p-0 md:w-72"
        align="end"
        onOpenAutoFocus={(event) => {
          // cmdk's Command root is tabbable, so Radix would focus that
          // instead of the search field. Focus the native input from the
          // already-mounted popover content.
          event.preventDefault();
          const root = event.currentTarget as HTMLElement;
          const input =
            searchInputRef.current ??
            root.querySelector<HTMLInputElement>('input');
          input?.focus();
        }}
        onCloseAutoFocus={(event) => {
          // Keep Radix from focusing an element outside the dialog, then
          // put keyboard users back on the trigger.
          event.preventDefault();
          triggerRef.current?.focus();
        }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <Command shouldFilter={false}>
          <div className="flex items-center border-b px-3 h-11">
            <Search className="mr-2 h-4 w-4 shrink-0 opacity-50" />
            <input
              ref={searchInputRef}
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder={searchPlaceholder}
              className="flex h-9 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
              disabled={disabled}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              aria-label={searchPlaceholder}
              onKeyDown={(event) => {
                if (
                  event.key === 'Escape' ||
                  event.key === 'ArrowDown' ||
                  event.key === 'ArrowUp' ||
                  event.key === 'Enter' ||
                  event.key === 'Home' ||
                  event.key === 'End'
                ) {
                  return;
                }
                event.stopPropagation();
              }}
            />
          </div>
          <CommandList className="rounded-lg">
            {filteredOptions.length === 0 ? (
              <CommandEmpty>{emptyListMessage}</CommandEmpty>
            ) : (
              <CommandGroup>
                {filteredOptions.map((option, index) =>
                  option.value === COMBOBOX_TITLE ? (
                    <Label key={`${option.value}-${index}`}>
                      {option.label}
                    </Label>
                  ) : option.value.length === 0 ||
                    option.value === COMBOBOX_DELIMITER ? (
                    <CommandSeparator key={`${option.value}-${index}`} />
                  ) : (
                    <CommandItem
                      key={`${option.value}-${index}`}
                      value={option.searchText ?? option.label ?? option.value}
                      onSelect={() => handleSelect(option.value)}
                      onPointerDown={(event) => {
                        event.preventDefault();
                      }}
                      disabled={disabled}
                    >
                      <div className="flex items-center gap-2 w-full">
                        {renderOption ? renderOption(option) : option.label}
                        <Check
                          className={cn(
                            'ml-auto',
                            value === option.value
                              ? 'opacity-100'
                              : 'opacity-0',
                          )}
                        />
                      </div>
                    </CommandItem>
                  ),
                )}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
