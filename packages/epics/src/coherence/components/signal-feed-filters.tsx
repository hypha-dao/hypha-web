'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, SearchIcon } from 'lucide-react';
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
  Input,
  MultiSelect,
  ScrollableTabsList,
  Tabs,
  TabsTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useSpaceAccentPortalStyles } from '../../spaces/components/space-accent-portal-context';
import { signalTypeIcon } from './signal-type-icon';
import {
  SIGNAL_FEED_STAGES,
  type SignalFeedStage,
} from '../lib/signal-feed-stage';
import {
  SIGNAL_BOARD_SELECT_TEXT_CLASS,
  SIGNAL_FILTER_MULTI_SELECT_CLASS,
} from '../utils/signal-tag-badge-styles';
import { SignalFeedSortToggle } from './signal-feed-sort-toggle';

const STAGE_LABEL_KEY = {
  open: 'signalStageOpen',
  discussion: 'signalStageDiscussion',
  converted: 'signalStageConverted',
  archived: 'signalStageArchived',
} as const;

const MENU_CLASS =
  'min-w-44 rounded-none border border-border bg-background p-1 text-foreground shadow-none';

const ITEM_CLASS =
  'rounded-none text-1 uppercase tracking-[0.12em] data-[state=checked]:bg-foreground/5';

const FILTER_SELECT_CLASS = cn(
  SIGNAL_BOARD_SELECT_TEXT_CLASS,
  SIGNAL_FILTER_MULTI_SELECT_CLASS,
);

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
        align="start"
        sideOffset={6}
        className={cn(
          MENU_CLASS,
          searchable
            ? 'flex max-h-80 min-w-64 flex-col overflow-hidden'
            : 'max-h-72 overflow-y-auto',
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
  /** Signed-in member. Powers the Mine shortcut. */
  currentPersonId?: number | null;
  onPersonChange: (personIds: number[]) => void;
  signalTypes: readonly CoherenceOverviewType[];
  onTypeChange: (signalTypes: CoherenceOverviewType[]) => void;
  domainSlugs: readonly string[];
  domains: readonly { slug: string; name: string }[];
  onDomainChange: (domainSlugs: string[]) => void;
  titleQuery: string;
  onTitleQueryChange: (titleQuery: string) => void;
  /** Sits at the end of the search row, the same slot as Agreements. */
  action?: React.ReactNode;
  /** Sits at the start of the filter row. */
  leading?: React.ReactNode;
  className?: string;
};

/**
 * Sort is one control. Creator, domain, and signal type are filters.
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
  action,
  leading,
  className,
}: SignalFeedFiltersProps) {
  const t = useTranslations('CoherenceTab');
  const tCommon = useTranslations('Common');
  const selectLabels = React.useMemo(
    () => ({
      close: tCommon('close'),
      noResults: t('filterNoResults'),
    }),
    [t, tCommon],
  );

  const peopleOptions = React.useMemo(
    () =>
      people.map((person) => ({
        value: String(person.id),
        label: person.label,
      })),
    [people],
  );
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
  const mineActive =
    currentPersonId != null &&
    personIds.length === 1 &&
    personIds[0] === currentPersonId;

  return (
    <div className={cn('flex flex-col gap-4', className)}>
      <Tabs
        value={stage}
        onValueChange={(value) => {
          if ((SIGNAL_FEED_STAGES as readonly string[]).includes(value)) {
            onStageChange(value as SignalFeedStage);
          }
        }}
        className="w-full"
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
              {t(STAGE_LABEL_KEY[value])}
            </TabsTrigger>
          ))}
        </ScrollableTabsList>
      </Tabs>
      <div className="flex w-full items-center gap-3">
        <Input
          type="search"
          value={titleQuery}
          placeholder={t('searchSignals')}
          aria-label={t('searchSignals')}
          data-testid="signal-title-search"
          onChange={(event) => onTitleQueryChange(event.target.value)}
          leftIcon={<SearchIcon className="text-accent-9" size="16px" />}
          rootClassName="min-w-0 flex-1"
          className="min-w-0"
        />
        {action}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {leading}
          <SignalFeedSortToggle sort={sort} onChange={onSortChange} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-1 font-medium uppercase tracking-[0.12em] text-muted-foreground">
            {t('signalFilters')}
          </span>
          <div
            className="flex items-center gap-2"
            data-testid="signal-people-pill"
          >
            <div className="w-56">
              <MultiSelect
                options={peopleOptions}
                value={personIds.map(String)}
                allowCreate={false}
                allowToggleAll={false}
                showFullSelection
                placeholder={t('signalFilterCreator')}
                searchPlaceholder={t('filterOptionSearch')}
                labels={selectLabels}
                textClassName={SIGNAL_BOARD_SELECT_TEXT_CLASS}
                className={FILTER_SELECT_CLASS}
                onValueChange={(values) =>
                  onPersonChange(
                    values
                      .map((value) => Number(value))
                      .filter((id) => Number.isInteger(id) && id > 0),
                  )
                }
              />
            </div>
            {currentPersonId != null ? (
              <Button
                type="button"
                variant={mineActive ? 'default' : 'outline'}
                colorVariant="neutral"
                size="sm"
                aria-pressed={mineActive}
                data-testid="signal-creator-mine"
                className={cn(
                  'h-7 min-h-0 px-2.5 py-0',
                  mineActive &&
                    '!bg-foreground !text-background hover:!bg-foreground/90',
                )}
                onClick={() =>
                  onPersonChange(mineActive ? [] : [currentPersonId])
                }
              >
                {t('signalFilterMine')}
              </Button>
            ) : null}
          </div>
          <div className="w-56" data-testid="signal-domain-pill">
            <MultiSelect
              options={domainOptions}
              value={[...domainSlugs]}
              allowCreate={false}
              allowToggleAll={false}
              showFullSelection
              placeholder={t('signalFilterAllDomains')}
              searchPlaceholder={t('filterOptionSearch')}
              labels={selectLabels}
              textClassName={SIGNAL_BOARD_SELECT_TEXT_CLASS}
              className={FILTER_SELECT_CLASS}
              onValueChange={(values) => onDomainChange(values)}
            />
          </div>
          <div className="w-56" data-testid="signal-type-pill">
            <MultiSelect
              options={typeOptions}
              value={[...signalTypes]}
              allowCreate={false}
              allowToggleAll={false}
              showFullSelection
              placeholder={t('signalFilterAllTypes')}
              searchPlaceholder={t('filterOptionSearch')}
              labels={selectLabels}
              textClassName={SIGNAL_BOARD_SELECT_TEXT_CLASS}
              className={FILTER_SELECT_CLASS}
              onValueChange={(values) =>
                onTypeChange(
                  COHERENCE_OVERVIEW_TYPES.filter((type) =>
                    values.includes(type),
                  ),
                )
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}
