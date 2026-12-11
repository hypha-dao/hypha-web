'use client';

import React from 'react';
import { Check, Search, X } from 'lucide-react';
import { ChevronDownIcon } from '@radix-ui/themes';
import type { Person } from '@hypha-platform/core/client';
import {
  Image,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { personRosterDisplayLabel } from '../../common/human-chat-panel/build-space-roster-mention-candidates';

/** Match `@hypha-platform/ui` SelectTrigger sizing/look. */
const TRIGGER_CLASS =
  'flex h-10 w-full items-center justify-between rounded-none border border-border bg-neutral-1 px-3 py-2 text-2 font-normal focus:outline-none focus-visible:border-foreground focus-visible:outline-none data-[state=open]:border-foreground disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer';

type MemberOption = {
  value: string;
  label: string;
  searchText: string;
  avatarUrl?: string | null;
};

function toMemberOptions(
  members: Person[],
  unknownLabel: string,
): MemberOption[] {
  return members.map((person) => {
    const label = personRosterDisplayLabel(person, unknownLabel);
    return {
      value: String(person.id),
      label,
      searchText: [label, person.nickname, person.email]
        .filter(Boolean)
        .join(' ')
        .toLowerCase(),
      avatarUrl: person.avatarUrl,
    };
  });
}

function MemberAvatar({
  label,
  avatarUrl,
  size = 'sm',
}: {
  label: string;
  avatarUrl?: string | null;
  size?: 'sm' | 'xs';
}) {
  const dim = size === 'xs' ? 16 : 20;
  const className =
    size === 'xs'
      ? 'size-4 min-h-4 shrink-0 rounded-full object-cover'
      : 'size-5 min-h-5 shrink-0 rounded-full object-cover';

  if (avatarUrl) {
    return (
      <Image
        src={avatarUrl}
        alt={label}
        width={dim}
        height={dim}
        className={className}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full bg-neutral-4 font-medium text-neutral-11',
        size === 'xs' ? 'size-4 text-[10px]' : 'size-5 text-1',
      )}
    >
      {label.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

export type SpaceMemberSelectLeadingOption = {
  value: string;
  label: string;
  searchText?: string;
};

type SpaceMemberSelectBaseProps = {
  members: Person[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyListMessage?: string;
  unknownLabel?: string;
  disabled?: boolean;
  className?: string;
  /**
   * Prefer `false` inside a modal Dialog and pass `portalContainer` so the
   * menu portals into the dialog (body has `pointer-events: none`). `true`
   * is for pickers outside dialogs.
   */
  popoverModal?: boolean;
  /** Portal target — set to the open Dialog content when used inside one. */
  portalContainer?: HTMLElement | null;
  /** Extra choices shown above the roster (e.g. "Assigned to me"). */
  leadingOptions?: SpaceMemberSelectLeadingOption[];
};

/** Exported for unit tests — strip accents and lowercase for member search. */
export function normalizeMemberSearch(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Every whitespace-separated token must appear in the member search text. */
export function memberMatchesSearch(searchText: string, term: string): boolean {
  const haystack = normalizeMemberSearch(searchText);
  const tokens = normalizeMemberSearch(term).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.every((token) => haystack.includes(token));
}

type SpaceMemberSingleSelectProps = SpaceMemberSelectBaseProps & {
  mode?: 'single';
  value: string | null;
  onChange: (value: string | null) => void;
  unassignedLabel?: string;
  allowUnassigned?: boolean;
};

type SpaceMemberMultiSelectProps = SpaceMemberSelectBaseProps & {
  mode: 'multi';
  value: string[];
  onChange: (value: string[]) => void;
};

export type SpaceMemberSelectProps =
  | SpaceMemberSingleSelectProps
  | SpaceMemberMultiSelectProps;

export function SpaceMemberSelect(props: SpaceMemberSelectProps) {
  const {
    members,
    placeholder = 'Select…',
    searchPlaceholder = 'Search members…',
    emptyListMessage = 'No members found.',
    unknownLabel = 'Unknown member',
    disabled = false,
    className,
    popoverModal = true,
    portalContainer,
    leadingOptions = [],
  } = props;

  const isMulti = props.mode === 'multi';
  const [open, setOpen] = React.useState(false);
  const [searchTerm, setSearchTerm] = React.useState('');
  const searchInputRef = React.useRef<HTMLInputElement>(null);

  // A modal popover inside a modal dialog shares one body pointer-events
  // lock. Escape that dismisses both in the same key leaves that lock on.
  // Close only the menu here, before the dialog's document listener runs.
  React.useEffect(() => {
    if (!open || !popoverModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setSearchTerm('');
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, popoverModal]);

  const options = React.useMemo(
    () => toMemberOptions(members, unknownLabel),
    [members, unknownLabel],
  );

  const filteredLeadingOptions = React.useMemo(() => {
    if (!searchTerm.trim()) return leadingOptions;
    return leadingOptions.filter((option) =>
      memberMatchesSearch(option.searchText ?? option.label, searchTerm),
    );
  }, [leadingOptions, searchTerm]);

  const filteredOptions = React.useMemo(() => {
    if (!searchTerm.trim()) return options;
    return options.filter((option) =>
      memberMatchesSearch(option.searchText, searchTerm),
    );
  }, [options, searchTerm]);

  const selectedIds = isMulti ? props.value : props.value ? [props.value] : [];

  const selectedLeadingOption = !isMulti
    ? leadingOptions.find((option) => option.value === props.value)
    : undefined;

  const selectedOptions = options.filter((option) =>
    selectedIds.includes(option.value),
  );

  const unassignedLabel =
    !isMulti && props.allowUnassigned !== false
      ? props.unassignedLabel ?? 'Unassigned'
      : null;

  const selectSingle = (id: string | null) => {
    if (disabled || isMulti) return;
    props.onChange(id);
    setOpen(false);
    setSearchTerm('');
  };

  const toggleMulti = (id: string) => {
    if (disabled || !isMulti) return;
    const next = props.value.includes(id)
      ? props.value.filter((value) => value !== id)
      : [...props.value, id];
    props.onChange(next);
  };

  const onOptionPointerDown = (
    event: React.PointerEvent,
    action: () => void,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    action();
  };

  // Keyboard activation (Enter/Space) fires `click`, not `pointerdown`.
  const onOptionKeyDown = (event: React.KeyboardEvent, action: () => void) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      action();
    }
  };

  const hasChips = isMulti && selectedOptions.length > 0;

  return (
    <Popover
      modal={popoverModal}
      open={open && !disabled}
      onOpenChange={(next) => {
        if (disabled) return;
        setOpen(next);
        if (!next) {
          setSearchTerm('');
          // Nested modal popovers can leave body pointer-events:none after
          // close (Create card then ignores clicks). Clear the stuck lock.
          if (popoverModal) {
            requestAnimationFrame(() => {
              if (document.body.style.pointerEvents === 'none') {
                document.body.style.pointerEvents = '';
              }
            });
          }
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open && !disabled}
          disabled={disabled}
          className={cn(
            TRIGGER_CLASS,
            hasChips ? 'h-auto min-h-6' : 'h-6',
            className,
          )}
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {isMulti ? (
              selectedOptions.length > 0 ? (
                selectedOptions.map((option) => (
                  <span
                    key={option.value}
                    className="inline-flex max-w-full items-center gap-1 rounded-full bg-neutral-3 px-1.5 py-0.5 text-1 text-neutral-12"
                  >
                    <MemberAvatar
                      label={option.label}
                      avatarUrl={option.avatarUrl}
                      size="xs"
                    />
                    <span className="truncate">{option.label}</span>
                    <span
                      role="button"
                      tabIndex={-1}
                      className="rounded-full p-0.5 hover:bg-neutral-5"
                      onPointerDown={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        props.onChange(
                          props.value.filter((id) => id !== option.value),
                        );
                      }}
                    >
                      <X className="size-3" />
                    </span>
                  </span>
                ))
              ) : (
                <span className="truncate text-neutral-11">{placeholder}</span>
              )
            ) : selectedLeadingOption ? (
              <span className="truncate">{selectedLeadingOption.label}</span>
            ) : selectedOptions[0] ? (
              <div className="flex min-w-0 items-center gap-1.5">
                <MemberAvatar
                  label={selectedOptions[0].label}
                  avatarUrl={selectedOptions[0].avatarUrl}
                  size="xs"
                />
                <span className="truncate">{selectedOptions[0].label}</span>
              </div>
            ) : (
              <span className="truncate text-neutral-11">
                {unassignedLabel ?? placeholder}
              </span>
            )}
          </div>
          <span className="w-2 shrink-0">
            <ChevronDownIcon className="size-2" />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="z-[200] w-[var(--radix-popover-trigger-width)] min-w-[14rem] p-0"
        align="start"
        container={portalContainer ?? undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          // Focus search so typing filters immediately (dialog focus traps
          // otherwise leave the caret elsewhere).
          requestAnimationFrame(() => searchInputRef.current?.focus());
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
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
            {!isMulti && unassignedLabel ? (
              <button
                type="button"
                aria-pressed={!props.value}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-2 hover:bg-accent-3"
                onPointerDown={(event) =>
                  onOptionPointerDown(event, () => selectSingle(null))
                }
                onKeyDown={(event) =>
                  onOptionKeyDown(event, () => selectSingle(null))
                }
              >
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-neutral-4 text-1 text-neutral-11">
                  —
                </span>
                <span className="flex-1 truncate">{unassignedLabel}</span>
                <Check
                  className={cn(
                    'ml-auto size-3.5',
                    !props.value ? 'opacity-100' : 'opacity-0',
                  )}
                />
              </button>
            ) : null}

            {!isMulti
              ? filteredLeadingOptions.map((option) => {
                  const isSelected = props.value === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={isSelected}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-2 hover:bg-accent-3',
                        isSelected && 'bg-accent-3/60',
                      )}
                      onPointerDown={(event) =>
                        onOptionPointerDown(event, () =>
                          selectSingle(option.value),
                        )
                      }
                      onKeyDown={(event) =>
                        onOptionKeyDown(event, () => selectSingle(option.value))
                      }
                    >
                      <span className="flex-1 truncate">{option.label}</span>
                      <Check
                        className={cn(
                          'ml-auto size-3.5',
                          isSelected ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                    </button>
                  );
                })
              : null}

            {filteredOptions.length === 0 &&
            (isMulti || filteredLeadingOptions.length === 0) ? (
              <p className="px-2 py-3 text-2 text-neutral-11">
                {emptyListMessage}
              </p>
            ) : (
              filteredOptions.map((option) => {
                const isSelected = selectedIds.includes(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={cn(
                      'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-2 hover:bg-accent-3',
                      isSelected && 'bg-accent-3/60',
                    )}
                    onPointerDown={(event) =>
                      onOptionPointerDown(event, () =>
                        isMulti
                          ? toggleMulti(option.value)
                          : selectSingle(option.value),
                      )
                    }
                    onKeyDown={(event) =>
                      onOptionKeyDown(event, () =>
                        isMulti
                          ? toggleMulti(option.value)
                          : selectSingle(option.value),
                      )
                    }
                  >
                    {isMulti ? (
                      <div
                        className={cn(
                          'flex size-3.5 shrink-0 items-center justify-center rounded-sm border border-primary',
                          isSelected
                            ? 'bg-primary text-primary-foreground'
                            : 'opacity-50 [&_svg]:invisible',
                        )}
                      >
                        <Check className="size-3" />
                      </div>
                    ) : null}
                    <MemberAvatar
                      label={option.label}
                      avatarUrl={option.avatarUrl}
                      size="xs"
                    />
                    <span className="flex-1 truncate">{option.label}</span>
                    {!isMulti ? (
                      <Check
                        className={cn(
                          'ml-auto size-3.5',
                          isSelected ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                    ) : null}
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
