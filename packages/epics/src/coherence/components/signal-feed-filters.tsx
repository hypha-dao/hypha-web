'use client';

import React from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ChevronDown, SearchIcon, X } from 'lucide-react';
import {
  COHERENCE_OVERVIEW_TYPES,
  type CoherenceOverviewType,
  type SignalSort,
} from '@hypha-platform/core/client';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  MultiSelect,
  ScrollableTabsList,
  Tabs,
  TabsTrigger,
  useIsMobile,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useSpaceAccentPortalStyles } from '../../spaces/components/space-accent-portal-context';
import { signalTypeIcon, SignalTypeIcon } from './signal-type-icon';
import { ExpandableToolbarSearch } from '../../common/expandable-toolbar-search';
import {
  FeedFilterMenu,
  FeedFilterMenuLabel,
} from '../../common/feed-filter-menu';
import {
  SIGNAL_FEED_STAGES,
  type SignalFeedStage,
} from '../lib/signal-feed-stage';
import { SignalFeedSortToggle } from './signal-feed-sort-toggle';

const STAGE_LABEL_KEY = {
  open: 'signalStageOpen',
  discussion: 'signalStageDiscussion',
  archived: 'signalStageArchived',
} as const;

const MENU_CLASS =
  'min-w-44 rounded-none border border-border bg-background p-1 text-foreground shadow-none';

const ITEM_CLASS =
  'rounded-none text-1 uppercase tracking-[0.12em] data-[state=checked]:bg-foreground/5';

type FilterPillProps<T extends string> = {
  label: string;
  heading: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  testId: string;
  searchPlaceholder?: string;
  searchEmptyLabel?: string;
};

export function FilterPill<T extends string>({
  label,
  heading,
  value,
  options,
  onChange,
  testId,
  searchPlaceholder,
  searchEmptyLabel,
}: FilterPillProps<T>) {
  const portalStyle = useSpaceAccentPortalStyles();
  const isMobile = useIsMobile() ?? false;
  const searchRef = React.useRef<HTMLInputElement>(null);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const searchable = Boolean(searchPlaceholder);
  const needle = query.trim().toLocaleLowerCase();
  const visibleOptions =
    searchable && needle
      ? options.filter((option) =>
          option.label.toLocaleLowerCase().includes(needle),
        )
      : options;
  React.useEffect(() => {
    if (!open || !searchable) return;
    // DropdownMenuContent's public types omit onOpenAutoFocus.
    const focusSearch = () => {
      searchRef.current?.focus({ preventScroll: true });
    };
    const rafId = requestAnimationFrame(focusSearch);
    const timeoutId = window.setTimeout(focusSearch, 0);
    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(timeoutId);
    };
  }, [open, searchable]);
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          data-testid={testId}
          className="data-[state=open]:border-foreground/40 data-[state=open]:bg-foreground/5"
        >
          {label}
          <ChevronDown
            className="size-3.5 shrink-0"
            strokeWidth={1.25}
            aria-hidden
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={isMobile ? 'center' : 'start'}
        side="bottom"
        sideOffset={isMobile ? 0 : 6}
        avoidCollisions={!isMobile}
        className={cn(
          MENU_CLASS,
          searchable
            ? 'flex max-h-80 min-w-64 flex-col overflow-hidden'
            : 'max-h-72 overflow-y-auto',
          isMobile &&
            'data-[side=bottom]:!fixed data-[side=bottom]:!inset-x-0 data-[side=bottom]:!bottom-0 data-[side=bottom]:!top-auto data-[side=bottom]:!left-0 data-[side=bottom]:!right-0 data-[side=bottom]:!w-full data-[side=bottom]:!max-w-none data-[side=bottom]:!translate-x-0 data-[side=bottom]:!translate-y-0 data-[side=bottom]:rounded-none data-[side=bottom]:border-x-0 data-[side=bottom]:border-b-0 data-[side=bottom]:pb-[max(0.75rem,env(safe-area-inset-bottom))]',
        )}
        style={portalStyle}
        data-space-accent-scope
      >
        <DropdownMenuLabel className="px-3 pb-1.5 pt-2 text-1 font-medium text-muted-foreground">
          {heading}
        </DropdownMenuLabel>
        {searchable ? (
          <div className="px-1 pb-1">
            <div className="relative">
              <SearchIcon
                className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <input
                ref={searchRef}
                type="search"
                value={query}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                data-testid={`${testId}-search`}
                autoComplete="off"
                className="h-8 w-full rounded-none border border-border bg-background pl-7 pr-2 text-2 text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:border-foreground"
                onChange={(event) => setQuery(event.target.value)}
                onPointerDown={(event) => event.stopPropagation()}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') event.stopPropagation();
                }}
              />
            </div>
          </div>
        ) : null}
        <div className={cn(searchable && 'min-h-0 overflow-y-auto')}>
          {visibleOptions.length === 0 ? (
            <p className="px-3 py-2 text-1 text-muted-foreground">
              {searchEmptyLabel}
            </p>
          ) : (
            <DropdownMenuRadioGroup
              value={value}
              onValueChange={(next) => onChange(next as T)}
            >
              {visibleOptions.map((option) => (
                <DropdownMenuRadioItem
                  key={option.value}
                  value={option.value}
                  className={ITEM_CLASS}
                >
                  {option.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type FilterMultiSelectOption = {
  value: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
};

/** Compact multiselect. The closed label shows the category or the selection. */
export function FilterMultiSelect({
  testId,
  placeholder,
  options,
  value,
  onValueChange,
  searchPlaceholder,
  labels,
}: {
  testId: string;
  placeholder: string;
  options: readonly FilterMultiSelectOption[];
  value: readonly string[];
  onValueChange: (values: string[]) => void;
  searchPlaceholder: string;
  labels: { close: string; noResults: string };
}) {
  const isMobile = useIsMobile() ?? false;
  return (
    <MultiSelect
      labelTrigger
      // Mobile FeedFilterMenu uses a Sheet (dialog). Non-modal popovers
      // portal outside that layer and never receive pointer events.
      modalPopover={isMobile}
      data-testid={testId}
      options={[...options]}
      value={[...value]}
      allowCreate={false}
      allowToggleAll={false}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      labels={labels}
      onValueChange={onValueChange}
      className="w-full max-w-full shrink justify-between"
    />
  );
}

export type SignalFeedPerson = {
  id: number;
  label: string;
};

export type SignalFeedFiltersProps = {
  stage: SignalFeedStage;
  onStageChange: (stage: SignalFeedStage) => void;
  sort: SignalSort;
  onSortChange: (sort: SignalSort) => void;
  personIds: readonly number[];
  people: readonly SignalFeedPerson[];
  /** Signed-in member. Their name is listed first in the creator filter. */
  currentPersonId?: number | null;
  onPersonChange: (personIds: number[]) => void;
  signalTypes: readonly CoherenceOverviewType[];
  onTypeChange: (signalTypes: CoherenceOverviewType[]) => void;
  domainSlugs: readonly string[];
  domains: readonly { slug: string; name: string }[];
  onDomainChange: (domainSlugs: string[]) => void;
  titleQuery: string;
  onTitleQueryChange: (titleQuery: string) => void;
  /** Clears creator, domain, and type filters together. */
  onClearFilters?: () => void;
  /** Signals in each stage, before the selected tab. Omitted while the list is loading. */
  stageCounts?: Partial<Record<SignalFeedStage, number>>;
  /** Sits at the end of the search row, the same slot as Agreements. */
  action?: React.ReactNode;
  /** Sits at the start of the filter row. */
  leading?: React.ReactNode;
  className?: string;
};

function FilterChip({
  label,
  type,
  onRemove,
}: {
  label: string;
  type?: string;
  onRemove: () => void;
}) {
  const t = useTranslations('CoherenceTab');
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={t('removeFilter', { label })}
      data-testid="signal-filter-chip"
      className="inline-flex h-8 max-w-full items-center gap-1.5 border border-border bg-background px-2 text-1 text-foreground hover:border-foreground"
    >
      {type ? (
        <SignalTypeIcon type={type} className="size-3.5 shrink-0" />
      ) : null}
      <span className="min-w-0 truncate">{label}</span>
      <X className="size-3 shrink-0" strokeWidth={1.25} aria-hidden />
    </button>
  );
}

/**
 * Sort is one control. Creator (author), domain, and signal type are filters.
 * The people filter matches `creatorId` only — not tagged members.
 */
export function SignalFeedFilters({
  stage,
  onStageChange,
  sort,
  onSortChange,
  personIds,
  people,
  currentPersonId,
  onPersonChange,
  signalTypes,
  onTypeChange,
  domainSlugs,
  domains,
  onDomainChange,
  titleQuery,
  onTitleQueryChange,
  onClearFilters,
  stageCounts,
  action,
  leading,
  className,
}: SignalFeedFiltersProps) {
  const t = useTranslations('CoherenceTab');
  const tCommon = useTranslations('Common');
  const format = useFormatter();
  const isMobile = useIsMobile() ?? false;
  const selectLabels = React.useMemo(
    () => ({
      close: tCommon('close'),
      noResults: t('filterNoResults'),
    }),
    [t, tCommon],
  );

  const peopleOptions = React.useMemo(() => {
    const ordered =
      currentPersonId == null
        ? people
        : [
            ...people.filter((person) => person.id === currentPersonId),
            ...people.filter((person) => person.id !== currentPersonId),
          ];
    return ordered.map((person) => ({
      value: String(person.id),
      label: person.label,
    }));
  }, [currentPersonId, people]);
  const typeOptions = React.useMemo(
    () =>
      COHERENCE_OVERVIEW_TYPES.map((value) => ({
        value,
        label: t(`types.${value}`),
        icon: signalTypeIcon(value),
      })),
    [t],
  );
  const domainOptions = React.useMemo(
    () =>
      domains.map((domain) => ({
        value: domain.slug,
        label: domain.name,
      })),
    [domains],
  );
  const filtersActive =
    personIds.length > 0 || signalTypes.length > 0 || domainSlugs.length > 0;

  const clearFilters = React.useCallback(() => {
    if (onClearFilters) {
      onClearFilters();
      return;
    }
    onPersonChange([]);
    onTypeChange([]);
    onDomainChange([]);
  }, [onClearFilters, onDomainChange, onPersonChange, onTypeChange]);

  const filterControls = (
    <div className="grid w-full min-w-0 max-w-full gap-3">
      {leading}
      <div className="grid w-full min-w-0 max-w-full gap-2 [&>*]:min-w-0 [&>*]:max-w-full">
        <FeedFilterMenuLabel>{t('signalFilters')}</FeedFilterMenuLabel>
        <FilterMultiSelect
          testId="signal-people-pill"
          placeholder={t('signalFilterPeople')}
          options={peopleOptions}
          value={personIds.map(String)}
          searchPlaceholder={t('signalFilterSearchPeople')}
          labels={selectLabels}
          onValueChange={(values) =>
            onPersonChange(
              values
                .map((value) => Number(value))
                .filter((id) => Number.isInteger(id) && id > 0),
            )
          }
        />
        <FilterMultiSelect
          testId="signal-domain-pill"
          placeholder={t('signalFilterDomain')}
          options={domainOptions}
          value={[...domainSlugs]}
          searchPlaceholder={t('filterOptionSearch')}
          labels={selectLabels}
          onValueChange={(values) => onDomainChange(values)}
        />
        <FilterMultiSelect
          testId="signal-type-pill"
          placeholder={t('signalFilterByType')}
          options={typeOptions}
          value={[...signalTypes]}
          searchPlaceholder={t('filterOptionSearch')}
          labels={selectLabels}
          onValueChange={(values) =>
            onTypeChange(
              COHERENCE_OVERVIEW_TYPES.filter((type) => values.includes(type)),
            )
          }
        />
      </div>
      {filtersActive ? (
        <div className="flex justify-end border-t border-border pt-2">
          <button
            type="button"
            data-testid="signal-filters-clear"
            onClick={clearFilters}
            className="text-1 text-muted-foreground hover:text-foreground"
          >
            {t('filtersClear')}
          </button>
        </div>
      ) : null}
    </div>
  );

  return (
    <div className={cn('flex min-w-0 flex-col gap-4', className)}>
      <Tabs
        value={stage}
        onValueChange={(value) => {
          if ((SIGNAL_FEED_STAGES as readonly string[]).includes(value)) {
            onStageChange(value as SignalFeedStage);
          }
        }}
        className="w-full min-w-0"
      >
        <ScrollableTabsList
          triggerVariant="switch"
          aria-label={t('signalStages')}
          data-testid="signal-stage-tabs"
        >
          {SIGNAL_FEED_STAGES.map((value) => (
            <TabsTrigger
              key={value}
              value={value}
              variant="switch"
              data-testid={`signal-stage-${value}`}
            >
              <span className="inline-flex items-center gap-1">
                <span>{t(STAGE_LABEL_KEY[value])}</span>
                {stageCounts ? (
                  <span className="text-xs text-muted-foreground">
                    ({format.number(stageCounts[value] ?? 0)})
                  </span>
                ) : null}
              </span>
            </TabsTrigger>
          ))}
        </ScrollableTabsList>
      </Tabs>
      <div className="flex w-full min-w-0 flex-col gap-2">
        <div className="relative flex w-full min-w-0 items-center gap-2 sm:gap-3">
          <ExpandableToolbarSearch
            value={titleQuery}
            placeholder={t('searchSignals')}
            ariaLabel={t('searchSignals')}
            testId="signal-title-search"
            onChange={onTitleQueryChange}
            rootClassName="min-w-0 flex-1"
            inputClassName="min-w-0"
          />
          <FeedFilterMenu
            label={t('signalFilters')}
            active={filtersActive}
            testId="signal-feed-filter-button"
          >
            {filterControls}
          </FeedFilterMenu>
          {action}
        </div>
        {/* Sort sits under search — three equal boxes, no section label. */}
        <SignalFeedSortToggle sort={sort} onChange={onSortChange} />
        {/* Desktop / left-menu layouts: selected filters sit under the search row. */}
        {!isMobile && filtersActive ? (
          <div
            data-testid="signal-filter-chips"
            className="flex min-w-0 flex-wrap items-center gap-2"
          >
            {personIds.map((id) => {
              const person = people.find((entry) => entry.id === id);
              const label = person?.label ?? String(id);
              return (
                <FilterChip
                  key={`person-${id}`}
                  label={label}
                  onRemove={() =>
                    onPersonChange(personIds.filter((value) => value !== id))
                  }
                />
              );
            })}
            {domainSlugs.map((slug) => {
              const domain = domains.find((entry) => entry.slug === slug);
              const label = domain?.name ?? slug;
              return (
                <FilterChip
                  key={`domain-${slug}`}
                  label={label}
                  onRemove={() =>
                    onDomainChange(
                      domainSlugs.filter((value) => value !== slug),
                    )
                  }
                />
              );
            })}
            {signalTypes.map((type) => (
              <FilterChip
                key={`type-${type}`}
                type={type}
                label={t(`types.${type}`)}
                onRemove={() =>
                  onTypeChange(signalTypes.filter((value) => value !== type))
                }
              />
            ))}
            <button
              type="button"
              data-testid="signal-filters-clear-chips"
              onClick={clearFilters}
              className="h-8 px-2 text-1 text-muted-foreground hover:text-foreground"
            >
              {t('filtersClear')}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
