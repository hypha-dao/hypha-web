import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { CheckIcon, XCircle, ChevronDown, XIcon } from 'lucide-react';
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from './popover';
import { Button } from './button';
import { cn } from '@hypha-platform/ui-utils';
import { Badge } from './badge';
import { Separator } from './separator';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from './command';
import { useIsMobile } from './hooks/use-mobile';

/**
 * Variants for the multi-select component to handle different styles.
 * Uses class-variance-authority (cva) to define different styles based on "variant" prop.
 */
/** Quiet outline chips — hairline, no gray slabs / hover lift. */
const multiSelectVariants = cva(
  'm-0 max-w-[10rem] gap-1 truncate rounded-md border shadow-none font-normal',
  {
    variants: {
      variant: {
        default:
          'border-border/60 bg-transparent text-muted-foreground hover:bg-muted/30 hover:text-foreground',
        secondary:
          'border-accent-8/50 bg-accent-9/8 text-foreground hover:bg-accent-9/12',
        destructive:
          'border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/80',
        inverted: 'inverted',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

const TAG_USAGE_STORAGE_KEY = 'hypha:tag-picker-usage';

/**
 * Props for MultiSelect component
 */
interface MultiSelectProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof multiSelectVariants> {
  /**
   * An array of option objects to be displayed in the multi-select component.
   * Each option object has a label, value, and an optional icon.
   */
  options: {
    /** The text to display for the option. */
    label: string;
    /** The unique value associated with the option. */
    value: string;
    /** Optional icon component to display alongside the option. */
    icon?: React.ComponentType<{ className?: string }>;
    /**
     * Optional row kind for grouped lists.
     * - option: selectable row (default)
     * - heading: non-selectable section title
     * - separator: non-selectable visual divider
     */
    kind?: 'option' | 'heading' | 'separator';
  }[];

  /**
   * Callback function triggered when the selected values change.
   * Receives an array of the new selected values.
   */
  onValueChange: (value: string[]) => void;

  /** The default selected values when the component mounts. */
  defaultValue?: string[];

  /**
   * Placeholder text to be displayed when no values are selected.
   * Optional, defaults to "Select options".
   */
  placeholder?: string;

  /**
   * Placeholder text shown in the dropdown search input.
   * Optional, defaults to "Search...".
   */
  searchPlaceholder?: string;

  /**
   * Animation duration in seconds for the visual effects (e.g., bouncing badges).
   * Optional, defaults to 0 (no animation).
   */
  animation?: number;

  /**
   * Maximum number of items to display. Extra selected items will be summarized.
   * Optional, defaults to 3.
   */
  maxCount?: number;

  /**
   * Show every selected chip at full width, and let the trigger grow to fit them.
   */
  showFullSelection?: boolean;

  /**
   * The modality of the popover. When set to true, interaction with outside elements
   * will be disabled and only popover content will be visible to screen readers.
   * Optional, defaults to false.
   */
  modalPopover?: boolean;

  /**
   * If true, renders the multi-select component as a child of another component.
   * Optional, defaults to false.
   */
  asChild?: boolean;

  /**
   * Selected passed into selector
   */
  value?: string[];

  /**
   * Controls whether the "Select All" option is displayed in the dropdown.
   * Optional, defaults to true.
   */
  allowToggleAll?: boolean;

  /**
   * Controls whether users can create options that are not in `options`.
   * Optional, defaults to false.
   */
  allowCreate?: boolean;

  /**
   * Visual style of the dropdown list.
   * - default: checkbox-style multi-select rows
   * - tag-picker: cleaner tag rows with trailing selected indicator
   */
  uiStyle?: 'default' | 'tag-picker';

  /**
   * Closed control is a content-sized outline button. Empty shows
   * `placeholder`; with a selection it shows the chosen labels. The menu
   * stays wide enough for the option list.
   */
  labelTrigger?: boolean;

  /**
   * Additional class names to apply custom styles to the multi-select component.
   * Optional, can be used to add custom styles.
   */
  className?: string;

  /**
   * Typography for trigger, placeholder, selected chips, and option labels.
   * Use to override Button uppercase / tracking / semibold on the default trigger.
   */
  textClassName?: string;

  /**
   * Typography for grouped option headings (tag-picker categories).
   */
  headingClassName?: string;

  /**
   * Optional copy overrides for UI text.
   */
  labels?: {
    more?: (count: number) => string;
    noRecentTags?: string;
    noResults?: string;
    mostUsed?: string;
    allTags?: string;
    create?: (term: string) => string;
    createWarning?: string;
    clear?: string;
    close?: string;
  };

  /**
   * When creating a tag, return a warning (near-duplicate) to show above create.
   */
  getCreateWarning?: (term: string) => string | null;
}

const DEFAULT_MULTISELECT_LABELS = {
  more: (count: number) => `+ ${count} more`,
  noRecentTags: 'No recent tags yet. Start typing to search tags.',
  noResults: 'No results found.',
  mostUsed: '--- Most used tags ---',
  allTags: 'All tags',
  create: (term: string) => `Create "${term}"`,
  clear: 'Clear',
  close: 'Close',
} as const;

function isOptionDelimiter(option: { value: string; kind?: string }): boolean {
  if (option.kind === 'separator') return true;
  return option.value.length === 0 || option.value === '---';
}

function isOptionHeading(option: {
  kind?: string;
}): option is { kind: 'heading' } {
  return option.kind === 'heading';
}

function arraysShallowEqual(
  arr1: readonly string[],
  arr2: readonly string[],
): boolean {
  if (arr1 === arr2) return true;
  if (arr1.length !== arr2.length) return false;
  for (let i = 0; i < arr1.length; i++) {
    if (arr1[i] !== arr2[i]) return false;
  }
  return true;
}

/**
 * Checkbox glyph for multi-select rows.
 * Unselected must render an empty box — never a hidden checkmark. Hiding the
 * icon with `text-transparent` still leaves a visible Lucide stroke.
 */
function MultiSelectCheck({ checked }: { checked: boolean }) {
  return (
    <div
      className={cn(
        'mr-2 flex size-4 shrink-0 items-center justify-center rounded-[3px] border',
        checked
          ? 'border-foreground bg-foreground text-background'
          : 'border-muted-foreground/50 bg-background',
      )}
      aria-hidden
    >
      {checked ? <CheckIcon className="size-3 stroke-[2.5]" /> : null}
    </div>
  );
}

export const MultiSelect = React.forwardRef<
  HTMLButtonElement,
  MultiSelectProps
>(
  (
    {
      options = [],
      onValueChange,
      variant,
      defaultValue = [],
      placeholder = 'Select options',
      searchPlaceholder = 'Search...',
      animation = 0,
      maxCount = 3,
      showFullSelection = false,
      modalPopover = false,
      asChild = false,
      value,
      allowToggleAll = true,
      allowCreate = false,
      uiStyle = 'default',
      labelTrigger = false,
      className,
      textClassName,
      headingClassName,
      labels,
      getCreateWarning,
      ...props
    },
    ref,
  ) => {
    const MAX_TAG_PICKER_RESULTS = 8;
    const isMobile = useIsMobile() ?? false;
    const [selectedValues, setSelectedValues] =
      React.useState<string[]>(defaultValue);
    const [isPopoverOpen, setIsPopoverOpen] = React.useState(false);
    const [searchValue, setSearchValue] = React.useState('');
    const [tagUsageMap, setTagUsageMap] = React.useState<
      Record<string, number>
    >({});
    const trimmedSearchValue = searchValue.trim();
    const popoverContentRef = React.useRef<HTMLDivElement>(null);
    const listboxId = React.useId();
    const resolvedLabels = {
      ...DEFAULT_MULTISELECT_LABELS,
      ...(labels ?? {}),
    };
    const tagInputRef = React.useRef<HTMLInputElement>(null);
    const setTagInputRefs = React.useCallback(
      (node: HTMLInputElement | null) => {
        tagInputRef.current = node;
        if (!ref) return;
        const castedRef = ref as
          | React.Ref<HTMLInputElement>
          | React.Ref<HTMLButtonElement>;
        if (typeof castedRef === 'function') {
          castedRef(node as never);
          return;
        }
        if (castedRef && 'current' in castedRef) {
          (
            castedRef as React.MutableRefObject<
              HTMLInputElement | HTMLButtonElement | null
            >
          ).current = node;
        }
      },
      [ref],
    );

    React.useEffect(() => {
      if (value === undefined) return;
      const next = Array.isArray(value) ? (value as string[]) : [];
      setSelectedValues((prev) =>
        arraysShallowEqual(prev, next) ? prev : next,
      );
    }, [value]);

    React.useEffect(() => {
      if (uiStyle !== 'tag-picker') return;
      if (typeof window === 'undefined') return;
      try {
        const raw = window.localStorage.getItem(TAG_USAGE_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          setTagUsageMap(parsed as Record<string, number>);
        }
      } catch {
        // Ignore malformed local storage data.
      }
    }, [uiStyle]);

    const bumpTagUsage = React.useCallback(
      (tag: string) => {
        if (uiStyle !== 'tag-picker') return;
        if (!tag.trim()) return;
        const key = tag.trim().toLowerCase();
        setTagUsageMap((prev) => {
          const next = { ...prev, [key]: (prev[key] ?? 0) + 1 };
          if (typeof window !== 'undefined') {
            try {
              window.localStorage.setItem(
                TAG_USAGE_STORAGE_KEY,
                JSON.stringify(next),
              );
            } catch {
              // Ignore storage write failures.
            }
          }
          return next;
        });
      },
      [uiStyle],
    );
    const toggleOption = (option: string) => {
      const isRemoving = selectedValues.includes(option);
      const newSelectedValues = isRemoving
        ? selectedValues.filter((value) => value !== option)
        : [...selectedValues, option];
      setSelectedValues(newSelectedValues);
      onValueChange(newSelectedValues);
      if (!isRemoving) {
        bumpTagUsage(option);
      }
      setSearchValue('');
      if (uiStyle === 'tag-picker') {
        setIsPopoverOpen(false);
      }
    };

    const canCreateOption = React.useMemo(() => {
      const term = searchValue.trim();
      if (!allowCreate || term.length === 0) return false;
      const termLower = term.toLowerCase();
      const selectableOptions = options.filter(
        (option) =>
          !isOptionDelimiter(option) &&
          !isOptionHeading(option) &&
          option.kind !== 'separator',
      );
      const notInOptions = !selectableOptions.some(
        (option) =>
          option.value.toLowerCase() === termLower ||
          option.label.toLowerCase() === termLower,
      );
      const notAlreadySelected = !selectedValues.some(
        (selectedValue) => selectedValue.toLowerCase() === termLower,
      );
      return notInOptions && notAlreadySelected;
    }, [allowCreate, options, searchValue, selectedValues]);

    const handleClear = () => {
      setSelectedValues([]);
      onValueChange([]);
    };

    const clearExtraOptions = () => {
      const newSelectedValues = selectedValues.slice(0, maxCount);
      setSelectedValues(newSelectedValues);
      onValueChange(newSelectedValues);
    };

    // Nested inside a Sheet/Dialog: portal into that layer so the list is not
    // stuck under body { pointer-events: none }. Prefer the feed filter sheet.
    const nestedDialogContainer =
      modalPopover && typeof document !== 'undefined'
        ? document.querySelector<HTMLElement>('[data-feed-filter-sheet]') ??
          document.querySelector<HTMLElement>('[data-radix-dialog-content]')
        : null;

    React.useEffect(() => {
      if (!modalPopover || !isPopoverOpen || nestedDialogContainer) return;
      // Fallback when no dialog host is found: Dialog still disables body hits.
      const previous = document.body.style.pointerEvents;
      document.body.style.pointerEvents = 'auto';
      return () => {
        document.body.style.pointerEvents = previous;
      };
    }, [modalPopover, isPopoverOpen, nestedDialogContainer]);

    const toggleAll = () => {
      const selectableValues = options
        .filter(
          (option) =>
            !isOptionDelimiter(option) &&
            !isOptionHeading(option) &&
            option.kind !== 'separator',
        )
        .map((option) => option.value);
      if (selectedValues.length === selectableValues.length) {
        handleClear();
      } else {
        setSelectedValues(selectableValues);
        onValueChange(selectableValues);
      }
    };
    const getRankedOptions = React.useCallback(
      (term: string) => {
        const selectableOptions = options.filter(
          (option) =>
            !isOptionDelimiter(option) &&
            !isOptionHeading(option) &&
            option.kind !== 'separator',
        );
        const normalizedTerm = term.trim().toLowerCase();
        if (!normalizedTerm) {
          if (uiStyle !== 'tag-picker') {
            return selectableOptions;
          }
          const rankedByUsage = [...selectableOptions]
            .map((option) => ({
              option,
              usage: tagUsageMap[option.value.toLowerCase()] ?? 0,
            }))
            .sort((a, b) => {
              if (a.usage !== b.usage) return b.usage - a.usage;
              return a.option.label.localeCompare(b.option.label);
            })
            .map(({ option }) => option);
          return rankedByUsage.slice(0, 24);
        }

        const startsWithMatches: typeof selectableOptions = [];
        const containsMatches: typeof selectableOptions = [];
        for (const option of selectableOptions) {
          const valueLower = option.value.toLowerCase();
          const labelLower = option.label.toLowerCase();
          const startsWith =
            valueLower.startsWith(normalizedTerm) ||
            labelLower.startsWith(normalizedTerm);
          if (startsWith) {
            startsWithMatches.push(option);
            continue;
          }
          const contains =
            valueLower.includes(normalizedTerm) ||
            labelLower.includes(normalizedTerm);
          if (contains) {
            containsMatches.push(option);
          }
        }

        const ranked = [...startsWithMatches, ...containsMatches];
        return uiStyle === 'tag-picker'
          ? ranked.slice(0, MAX_TAG_PICKER_RESULTS)
          : ranked;
      },
      [options, tagUsageMap, uiStyle],
    );

    const filteredOptions = React.useMemo(() => {
      return getRankedOptions(trimmedSearchValue);
    }, [getRankedOptions, trimmedSearchValue]);
    const groupedFilteredTagPickerOptions = React.useMemo(() => {
      if (uiStyle !== 'tag-picker' || trimmedSearchValue.length === 0)
        return [];
      const rankedValues = new Set(
        filteredOptions.map((option) => option.value),
      );
      if (rankedValues.size === 0) return [];

      const groupedRows: Array<
        (typeof options)[number] & { __renderKind?: 'heading' | 'option' }
      > = [];
      let currentHeading: (typeof options)[number] | null = null;
      let currentOptions: (typeof options)[number][] = [];

      const flushCategory = () => {
        if (!currentHeading || currentOptions.length === 0) return;
        groupedRows.push({ ...currentHeading, __renderKind: 'heading' });
        groupedRows.push(
          ...currentOptions.map((option) => ({
            ...option,
            __renderKind: 'option' as const,
          })),
        );
      };

      for (const option of options) {
        if (isOptionHeading(option)) {
          flushCategory();
          currentHeading = option;
          currentOptions = [];
          continue;
        }

        if (isOptionDelimiter(option) || option.kind === 'separator') {
          flushCategory();
          currentHeading = null;
          currentOptions = [];
          continue;
        }

        if (!rankedValues.has(option.value)) continue;

        if (!currentHeading) {
          groupedRows.push({ ...option, __renderKind: 'option' });
          continue;
        }
        currentOptions.push(option);
      }

      flushCategory();
      return groupedRows;
    }, [filteredOptions, options, trimmedSearchValue, uiStyle]);
    const renderedOptions =
      uiStyle === 'tag-picker'
        ? trimmedSearchValue.length === 0
          ? filteredOptions
          : groupedFilteredTagPickerOptions.length > 0
          ? groupedFilteredTagPickerOptions
          : filteredOptions
        : filteredOptions;
    const createWarning = canCreateOption
      ? getCreateWarning?.(trimmedSearchValue) ?? null
      : null;

    const focusCommandItem = React.useCallback(
      (direction: 'first' | 'last') => {
        const listRoot = popoverContentRef.current;
        if (!listRoot) return;
        const commandItems = Array.from(
          listRoot.querySelectorAll<HTMLElement>('[cmdk-item]'),
        ).filter((item) => item.getAttribute('aria-disabled') !== 'true');
        if (commandItems.length === 0) return;
        const target =
          direction === 'last'
            ? commandItems[commandItems.length - 1]
            : commandItems[0];
        target?.focus();
      },
      [],
    );

    const handleInputKeyDown = (
      event: React.KeyboardEvent<HTMLInputElement>,
    ) => {
      if (event.key === 'Enter') {
        const term = event.currentTarget.value.trim();
        if (canCreateOption && term.length > 0) {
          event.preventDefault();
          toggleOption(term);
          return;
        }
        if (uiStyle === 'tag-picker') {
          event.preventDefault();
          if (term.length === 0) {
            return;
          }
          const topMatch = getRankedOptions(term)[0];
          if (topMatch) {
            toggleOption(topMatch.value);
          }
          return;
        }
        setIsPopoverOpen(true);
        return;
      }
      if (event.key === 'ArrowDown' && uiStyle === 'tag-picker') {
        event.preventDefault();
        if (!isPopoverOpen) {
          setIsPopoverOpen(true);
          requestAnimationFrame(() => focusCommandItem('first'));
          return;
        }
        focusCommandItem('first');
        return;
      }
      if (event.key === 'ArrowUp' && uiStyle === 'tag-picker') {
        event.preventDefault();
        if (!isPopoverOpen) {
          setIsPopoverOpen(true);
          requestAnimationFrame(() => focusCommandItem('last'));
          return;
        }
        focusCommandItem('last');
        return;
      }
      if (event.key === 'Backspace' && !event.currentTarget.value) {
        const newSelectedValues = [...selectedValues];
        newSelectedValues.pop();
        setSelectedValues(newSelectedValues);
        onValueChange(newSelectedValues);
      }
    };

    const labelTriggerText =
      selectedValues.length === 0
        ? placeholder
        : (() => {
            const names = selectedValues.map(
              (value) =>
                options.find((option) => option.value === value)?.label ??
                value,
            );
            return names.length === 1
              ? names[0]!
              : `${names[0]} +${names.length - 1}`;
          })();

    return (
      <Popover
        open={isPopoverOpen}
        onOpenChange={(open) => {
          setIsPopoverOpen(open);
        }}
        modal={modalPopover}
      >
        {uiStyle === 'tag-picker' ? (
          <PopoverAnchor asChild>
            <div
              role="group"
              aria-labelledby={props['aria-labelledby']}
              aria-label={
                props['aria-label'] ??
                (props['aria-labelledby'] ? undefined : placeholder)
              }
              className={cn(
                'flex w-full min-h-10 flex-wrap items-center gap-1 rounded-md border border-border/70 bg-background px-2 py-0 transition-colors',
                'focus-within:border-accent-8/60 focus-within:ring-1 focus-within:ring-accent-8/45',
                isPopoverOpen
                  ? 'rounded-t-none border-t border-t-border/55 shadow-[inset_0_1px_0_0_color-mix(in_srgb,var(--color-foreground)_7%,transparent)]'
                  : '',
                textClassName ?? 'text-sm',
                className,
              )}
              onClick={() => {
                tagInputRef.current?.focus();
              }}
            >
              {selectedValues.slice(0, maxCount).map((value) => {
                const option = options.find((o) => o.value === value);
                return (
                  <Badge
                    key={value}
                    variant="outline"
                    colorVariant="neutral"
                    size={1}
                    className={cn(
                      multiSelectVariants({ variant }),
                      textClassName,
                    )}
                    style={{ animationDuration: `${animation}s` }}
                  >
                    <span className="shrink-0 text-muted-foreground">#</span>
                    <span className="min-w-0 truncate">
                      {option?.label ?? value}
                    </span>
                    <button
                      type="button"
                      className="ml-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"
                      aria-label={`Remove ${option?.label ?? value}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleOption(value);
                      }}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                    </button>
                  </Badge>
                );
              })}
              {selectedValues.length > maxCount ? (
                <Badge
                  size={1}
                  variant="outline"
                  colorVariant="neutral"
                  className={cn(
                    multiSelectVariants({ variant }),
                    'max-w-none px-1.5 py-0.5 text-muted-foreground',
                    textClassName,
                  )}
                  style={{ animationDuration: `${animation}s` }}
                >
                  {resolvedLabels.more(selectedValues.length - maxCount)}
                  <button
                    type="button"
                    className="ml-1 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"
                    aria-label="Clear extra selected options"
                    onClick={(event) => {
                      event.stopPropagation();
                      clearExtraOptions();
                    }}
                  >
                    <XCircle className="h-3.5 w-3.5" />
                  </button>
                </Badge>
              ) : null}
              <input
                ref={setTagInputRefs}
                id={props.id}
                name={props.name}
                type="text"
                role="combobox"
                aria-autocomplete="list"
                aria-haspopup="listbox"
                aria-expanded={isPopoverOpen}
                aria-controls={listboxId}
                aria-invalid={props['aria-invalid']}
                aria-describedby={props['aria-describedby']}
                aria-labelledby={props['aria-labelledby']}
                onBlur={(event) => {
                  props.onBlur?.(
                    event as unknown as React.FocusEvent<HTMLButtonElement>,
                  );
                }}
                value={searchValue}
                onChange={(event) => {
                  const nextValue = event.currentTarget.value;
                  setSearchValue(nextValue);
                  setIsPopoverOpen(true);
                }}
                onFocus={(event) => {
                  props.onFocus?.(
                    event as unknown as React.FocusEvent<HTMLButtonElement>,
                  );
                  setIsPopoverOpen(true);
                }}
                onKeyDown={handleInputKeyDown}
                placeholder={searchPlaceholder}
                className={cn(
                  'h-6 min-h-0 min-w-[12ch] flex-1 border-0 bg-transparent px-1 py-0 text-foreground outline-none placeholder:text-muted-foreground',
                  textClassName ?? 'text-sm',
                )}
                disabled={props.disabled}
              />
            </div>
          </PopoverAnchor>
        ) : labelTrigger ? (
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              ref={ref}
              {...props}
              className={cn(
                'w-auto max-w-[16rem] shrink-0',
                selectedValues.length > 0 &&
                  'border-foreground/40 bg-foreground/5',
                className,
              )}
            >
              <span className="min-w-0 truncate">{labelTriggerText}</span>
              <ChevronDown
                className="size-3.5 shrink-0"
                strokeWidth={1.25}
                aria-hidden
              />
            </Button>
          </PopoverTrigger>
        ) : (
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              colorVariant="neutral"
              ref={ref}
              {...props}
              className={cn(
                'flex h-auto min-h-11 w-full min-w-0 items-center justify-between overflow-hidden rounded-md border p-1 [&_svg]:pointer-events-auto',
                textClassName,
                className,
              )}
            >
              {selectedValues.length > 0 ? (
                <div className="flex w-full min-w-0 items-center justify-between overflow-hidden">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 overflow-hidden">
                    {(showFullSelection
                      ? selectedValues
                      : selectedValues.slice(0, maxCount)
                    ).map((value) => {
                      const option = options.find((o) => o.value === value);
                      const IconComponent = option?.icon;
                      return (
                        <Badge
                          key={value}
                          variant="outline"
                          colorVariant="neutral"
                          size={1}
                          className={cn(
                            multiSelectVariants({ variant }),
                            'min-w-0 max-w-full shrink overflow-hidden',
                            textClassName,
                          )}
                          style={{ animationDuration: `${animation}s` }}
                        >
                          {IconComponent && (
                            <IconComponent className="mr-1 h-3.5 w-3.5 shrink-0" />
                          )}
                          <span className="min-w-0 flex-1 truncate">
                            {option?.label ?? value}
                          </span>
                          <button
                            type="button"
                            className="ml-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"
                            aria-label={`Remove ${option?.label ?? value}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleOption(value);
                            }}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        </Badge>
                      );
                    })}
                    {!showFullSelection && selectedValues.length > maxCount && (
                      <Badge
                        size={1}
                        variant="outline"
                        colorVariant="neutral"
                        className={cn(
                          multiSelectVariants({ variant }),
                          'max-w-none text-muted-foreground',
                          textClassName,
                        )}
                        style={{ animationDuration: `${animation}s` }}
                      >
                        {`+ ${selectedValues.length - maxCount} more`}
                        <button
                          type="button"
                          className="ml-1 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"
                          aria-label="Clear extra selected options"
                          onClick={(event) => {
                            event.stopPropagation();
                            clearExtraOptions();
                          }}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                        </button>
                      </Badge>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center justify-between">
                    <button
                      type="button"
                      className="mx-2 inline-flex h-4 items-center justify-center text-muted-foreground"
                      aria-label={resolvedLabels.clear}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleClear();
                      }}
                    >
                      <XIcon className="h-4" />
                    </button>
                    <Separator
                      orientation="vertical"
                      className="flex min-h-6 h-full"
                    />
                    <ChevronDown className="h-4 mx-2 cursor-pointer text-muted-foreground" />
                  </div>
                </div>
              ) : (
                <div className="mx-auto flex w-full min-w-0 items-center justify-between">
                  <span
                    className={cn(
                      'mx-3 min-w-0 flex-1 truncate text-muted-foreground',
                      textClassName ?? 'text-sm',
                    )}
                  >
                    {placeholder}
                  </span>
                  <ChevronDown className="mx-2 h-4 shrink-0 cursor-pointer text-muted-foreground" />
                </div>
              )}
            </Button>
          </PopoverTrigger>
        )}
        <PopoverContent
          ref={popoverContentRef}
          id={listboxId}
          role="listbox"
          container={nestedDialogContainer}
          // Nested filter sheets (modalPopover on phones): pin to the viewport
          // bottom. Other MultiSelects keep the anchored popover.
          side="bottom"
          align={modalPopover && isMobile ? 'center' : 'start'}
          sideOffset={modalPopover && isMobile ? 0 : 4}
          avoidCollisions={!(modalPopover && isMobile)}
          className={cn(
            // Above Sheet/Dialog chrome when nested in FeedFilterMenu.
            modalPopover ? 'z-[60]' : null,
            labelTrigger
              ? 'w-64 p-0'
              : uiStyle === 'tag-picker'
              ? 'w-[var(--radix-popover-anchor-width,var(--radix-popover-trigger-width))] p-0'
              : 'w-[var(--radix-popover-trigger-width)] p-0',
            modalPopover &&
              isMobile &&
              'data-[side=bottom]:!fixed data-[side=bottom]:!inset-x-0 data-[side=bottom]:!bottom-0 data-[side=bottom]:!top-auto data-[side=bottom]:!left-0 data-[side=bottom]:!right-0 data-[side=bottom]:!w-full data-[side=bottom]:!max-w-none data-[side=bottom]:!translate-x-0 data-[side=bottom]:!translate-y-0 data-[side=bottom]:rounded-none data-[side=bottom]:border-x-0 data-[side=bottom]:border-b-0 data-[side=bottom]:pb-[max(0.75rem,env(safe-area-inset-bottom))]',
          )}
          onOpenAutoFocus={(event) => {
            if (uiStyle === 'tag-picker') event.preventDefault();
          }}
          onEscapeKeyDown={() => setIsPopoverOpen(false)}
        >
          <Command
            shouldFilter={false}
            className={cn(uiStyle === 'tag-picker' && 'bg-popover')}
          >
            {uiStyle === 'default' ? (
              <CommandInput
                placeholder={searchPlaceholder}
                onKeyDown={handleInputKeyDown}
                value={searchValue}
                onValueChange={setSearchValue}
              />
            ) : null}
            <CommandList
              className={cn(
                uiStyle === 'tag-picker' &&
                  'max-h-[min(300px,50vh)] overscroll-contain',
              )}
            >
              <CommandEmpty>
                {uiStyle === 'tag-picker' && trimmedSearchValue.length === 0
                  ? resolvedLabels.noRecentTags
                  : resolvedLabels.noResults}
              </CommandEmpty>
              <CommandGroup>
                {allowToggleAll && uiStyle !== 'tag-picker' && (
                  <>
                    <CommandItem
                      key="all"
                      onSelect={toggleAll}
                      className="cursor-pointer"
                    >
                      <MultiSelectCheck
                        checked={selectedValues.length === options.length}
                      />
                      <span>(Select All)</span>
                    </CommandItem>
                    <CommandSeparator />
                  </>
                )}
                {renderedOptions.map((option, index) => {
                  if (
                    '__renderKind' in option &&
                    option.__renderKind === 'heading'
                  ) {
                    return (
                      <div
                        key={`typed-group-heading-${index}`}
                        className={cn(
                          'px-2 pb-1 pt-2 text-muted-foreground/55',
                          headingClassName ??
                            'text-1 font-normal leading-[calc(16/12)] tracking-normal normal-case',
                        )}
                      >
                        <span className="text-muted-foreground/35">• </span>
                        <span>{option.label}</span>
                      </div>
                    );
                  }
                  if (isOptionHeading(option)) {
                    return (
                      <div
                        key={`group-heading-${index}`}
                        className={cn(
                          'px-2 pb-1 pt-2 text-muted-foreground/55',
                          headingClassName ??
                            'text-1 font-normal leading-[calc(16/12)] tracking-normal normal-case',
                        )}
                      >
                        <span className="text-muted-foreground/35">• </span>
                        <span>{option.label}</span>
                      </div>
                    );
                  }
                  const isSelected = selectedValues.includes(option.value);
                  const isDelimiter = isOptionDelimiter(option);
                  return isDelimiter ? (
                    <CommandSeparator key={`sep-${index}`} />
                  ) : (
                    <CommandItem
                      key={`${option.value}-${index}`}
                      value={option.value}
                      onSelect={() => toggleOption(option.value)}
                      className={cn(
                        'cursor-pointer',
                        uiStyle === 'tag-picker' && 'py-1.5',
                      )}
                    >
                      {uiStyle === 'default' ? (
                        <MultiSelectCheck checked={isSelected} />
                      ) : null}
                      {option.icon && (
                        <option.icon className="mr-2 h-4 w-4 text-muted-foreground" />
                      )}
                      <span className={cn('flex-1 truncate', textClassName)}>
                        {option.label}
                      </span>
                      {uiStyle === 'tag-picker' ? (
                        <CheckIcon
                          className={cn(
                            'h-4 w-4 text-accent-11',
                            isSelected ? 'opacity-100' : 'opacity-0',
                          )}
                        />
                      ) : null}
                    </CommandItem>
                  );
                })}
                {canCreateOption ? (
                  <>
                    {renderedOptions.length > 0 ? <CommandSeparator /> : null}
                    {createWarning ? (
                      <div className="px-2 py-1.5 text-xs text-amber-700 dark:text-amber-400">
                        {createWarning}
                      </div>
                    ) : null}
                    <CommandItem
                      key={`create-${searchValue}`}
                      value={`create-${searchValue.trim().toLowerCase()}`}
                      onSelect={() => toggleOption(searchValue.trim())}
                      className="cursor-pointer"
                    >
                      <span>{resolvedLabels.create(searchValue.trim())}</span>
                    </CommandItem>
                  </>
                ) : null}
              </CommandGroup>
              {uiStyle === 'default' ? (
                <>
                  <CommandSeparator />
                  <CommandGroup>
                    <div className="flex items-center justify-between">
                      {selectedValues.length > 0 && (
                        <>
                          <CommandItem
                            onSelect={handleClear}
                            className="flex-1 justify-center cursor-pointer"
                          >
                            {resolvedLabels.clear}
                          </CommandItem>
                          <Separator
                            orientation="vertical"
                            className="flex min-h-6 h-full"
                          />
                        </>
                      )}
                      <CommandItem
                        onSelect={() => setIsPopoverOpen(false)}
                        className="flex-1 justify-center cursor-pointer max-w-full"
                      >
                        {resolvedLabels.close}
                      </CommandItem>
                    </div>
                  </CommandGroup>
                </>
              ) : null}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    );
  },
);

MultiSelect.displayName = 'MultiSelect';
