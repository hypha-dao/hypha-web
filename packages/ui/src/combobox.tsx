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
   * Modal popover (body pointer-events lock) when the combobox is NOT inside
   * a dialog. Inside a `[role=dialog]`, Combobox always uses a non-modal
   * popover and portals into the dialog so the search field stays in the
   * dialog FocusScope.
   */
  popoverModal?: boolean;
  triggerVariant?: React.ComponentProps<typeof Button>['variant'];
};

export const COMBOBOX_TITLE = '===';
export const COMBOBOX_DELIMITER = '---';

function isDisabledFormControl(element: HTMLElement): boolean {
  return (
    'disabled' in element && Boolean((element as HTMLButtonElement).disabled)
  );
}

function getTabbableElements(container: ParentNode): HTMLElement[] {
  const nodes: HTMLElement[] = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) => {
      const element = node as HTMLElement;
      if (
        element.hasAttribute('data-hypha-combobox-content') ||
        element.closest('[data-hypha-combobox-content]')
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      if (element.hasAttribute('data-radix-focus-guard')) {
        return NodeFilter.FILTER_SKIP;
      }
      if (element.inert || element.closest('[inert]')) {
        return NodeFilter.FILTER_REJECT;
      }
      const hiddenInput =
        element.tagName === 'INPUT' &&
        (element as HTMLInputElement).type === 'hidden';
      if (hiddenInput || element.getAttribute('aria-hidden') === 'true') {
        return NodeFilter.FILTER_REJECT;
      }
      if (element.hidden) return NodeFilter.FILTER_REJECT;
      if (isDisabledFormControl(element)) {
        return NodeFilter.FILTER_SKIP;
      }
      return element.tabIndex >= 0
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP;
    },
  });
  while (walker.nextNode()) {
    const element = walker.currentNode as HTMLElement;
    if (
      typeof element.checkVisibility === 'function' &&
      element.checkVisibility({ visibilityProperty: true }) === false
    ) {
      continue;
    }
    nodes.push(element);
  }
  return nodes;
}

function focusRelativeToTrigger(trigger: HTMLElement, direction: -1 | 1): void {
  const scope = trigger.closest('[role="dialog"]') ?? document;
  const tabbables = getTabbableElements(scope);
  const index = tabbables.indexOf(trigger);
  if (index === -1) {
    if (direction === -1) trigger.focus();
    return;
  }
  const nextIndex = index + direction;
  if (nextIndex >= 0 && nextIndex < tabbables.length) {
    tabbables[nextIndex]?.focus();
    return;
  }
  if (direction === -1) {
    trigger.focus();
    return;
  }
  if (
    scope instanceof HTMLElement &&
    scope.getAttribute('role') === 'dialog' &&
    tabbables.length > 0
  ) {
    tabbables[0]?.focus();
  }
}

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
  const restoreTriggerFocusRef = React.useRef(false);
  const pendingTabDirectionRef = React.useRef<-1 | 1 | null>(null);
  const [dialogContainer, setDialogContainer] =
    React.useState<HTMLElement | null>(null);
  const nestedInDialog = dialogContainer != null;

  const setTriggerNode = React.useCallback((node: HTMLButtonElement | null) => {
    triggerRef.current = node;
    const dialog = node?.closest('[role="dialog"]');
    setDialogContainer(dialog instanceof HTMLElement ? dialog : null);
  }, []);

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

  const dismissMenu = React.useCallback(() => {
    setOpen(false);
    setSearchTerm('');
  }, []);

  const closeMenu = React.useCallback(() => {
    restoreTriggerFocusRef.current = true;
    dismissMenu();
  }, [dismissMenu]);

  const tabOutOfMenu = React.useCallback(
    (shiftKey: boolean) => {
      pendingTabDirectionRef.current = shiftKey ? -1 : 1;
      dismissMenu();
    },
    [dismissMenu],
  );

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
  // Tab is handled on capture too: Popover's FocusScope always loops
  // (`loop: true`) even when non-modal, so a single tabbable search field
  // traps Tab. React's delegated onKeyDown would run too late.
  React.useEffect(() => {
    if (!open || disabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        return;
      }
      if (
        event.key !== 'Tab' ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      ) {
        return;
      }
      const target = event.target;
      const searchRoot = searchInputRef.current?.closest(
        '[data-hypha-combobox-content]',
      );
      if (!(target instanceof Node) || !searchRoot?.contains(target)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      tabOutOfMenu(event.shiftKey);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [closeMenu, disabled, open, tabOutOfMenu]);

  return (
    <Popover
      // Nested modal popovers aria-hide the dialog while the trigger still
      // has focus (Chrome: "Blocked aria-hidden... descendant retained
      // focus"). Dialog and Popover also resolve different FocusScope
      // copies in this monorepo, so a nested trap never pauses the dialog.
      // Portal into the dialog instead and let its trap include the search.
      modal={nestedInDialog ? false : popoverModal}
      open={open && !disabled}
      onOpenChange={(isOpen) => {
        if (disabled) return;
        setOpen(isOpen);
        if (!isOpen) setSearchTerm('');
      }}
    >
      <PopoverTrigger asChild>
        <Button
          ref={setTriggerNode}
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
        container={dialogContainer ?? undefined}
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
          event.preventDefault();
          if (restoreTriggerFocusRef.current) {
            restoreTriggerFocusRef.current = false;
            pendingTabDirectionRef.current = null;
            triggerRef.current?.focus();
            return;
          }
          const direction = pendingTabDirectionRef.current;
          pendingTabDirectionRef.current = null;
          if (direction != null && triggerRef.current) {
            focusRelativeToTrigger(triggerRef.current, direction);
            return;
          }
          if (!nestedInDialog && popoverModal) {
            triggerRef.current?.focus();
          }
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
                if (event.key === 'Tab') {
                  event.preventDefault();
                  event.stopPropagation();
                  tabOutOfMenu(event.shiftKey);
                  return;
                }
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
