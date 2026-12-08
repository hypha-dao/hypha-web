'use client';

import { useEffect, useState, type ElementType, type ReactNode } from 'react';
import {
  Compass,
  ChevronDown,
  ChevronRight,
  Circle,
  FileText,
  Globe2,
  Hash,
  LayoutGrid,
  MessageSquare,
  MessagesSquare,
  KanbanSquare,
  Radio,
  Scroll,
  Target,
  User,
  Users,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';

import {
  inboxFilterIsListed,
  MOBILE_INBOX_TABS,
  type InboxFilter,
  type MobileInboxTab,
} from './messages-inbox';
import { type MobileMessagesScope } from './mobile-messages-scope';

const SPACE_CATEGORY_ICONS: Record<MobileInboxTab, ElementType> = {
  all: MessagesSquare,
  direct: User,
  groups: Users,
  channels: Hash,
};

/** Channels, proposals, signals, quests, pipeline, and context sit under Spaces. */
const SPACE_FILTERS: readonly InboxFilter[] = [
  'rooms',
  'proposals',
  'signals',
  'quests',
  'pipeline',
  'context',
];

const SPACE_MENU = new Set<InboxFilter>(['spaces', ...SPACE_FILTERS]);

const TOP_FILTERS: readonly InboxFilter[] = [
  'all',
  'direct',
  'spaces',
  'ecosystem',
  'network',
];

type FilterCounts = Record<InboxFilter, { total: number; unread: number }>;

const NESTED = new Set<InboxFilter>(SPACE_FILTERS);

/** Same marks the rest of the app already uses for these places. */
const FILTER_ICONS: Record<InboxFilter, ElementType> = {
  all: MessagesSquare,
  direct: MessageSquare,
  spaces: LayoutGrid,
  rooms: Circle,
  proposals: FileText,
  signals: Radio,
  pipeline: KanbanSquare,
  quests: Scroll,
  context: Compass,
  ecosystem: Target,
  network: Globe2,
};

function FilterRow({
  filter,
  selected,
  counts,
  onSelect,
  afterTitle,
}: {
  filter: InboxFilter;
  selected: boolean;
  counts: FilterCounts;
  onSelect: (filter: InboxFilter) => void;
  /** Sits on the title line, after the label. Used for the Spaces chevron. */
  afterTitle?: ReactNode;
}) {
  const t = useTranslations('Connections');
  const Icon = FILTER_ICONS[filter];
  const nested = NESTED.has(filter);
  const { total, unread } = counts[filter];
  const title = t(`inbox.${filter}Title`);
  const description = t(`inbox.${filter}Body`);
  const unreadLabel =
    unread > 0 ? t('unread', { count: unread > 99 ? 99 : unread }) : null;
  const className = cn(
    'flex w-full min-w-0 items-start gap-3 border-b border-border py-4 pr-4 text-left hover:bg-accent-2',
    nested ? 'py-3 pl-12' : 'px-4',
    selected && 'bg-accent-2',
  );
  const content = (
    <>
      <Icon
        className="mt-0.5 size-4 shrink-0 text-foreground"
        strokeWidth={1.5}
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-3">
          <span className="flex min-w-0 flex-1 items-center gap-1">
            <span
              className={cn(
                'truncate text-3 text-foreground',
                selected && 'font-medium',
              )}
            >
              {title}
            </span>
            {afterTitle}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-2">
            {/* Hide 0 while Matrix is still catching up and for empty filters. */}
            {total > 0 ? (
              <span className="text-1 text-muted-foreground">{total}</span>
            ) : null}
            {unread > 0 ? (
              <span
                className="grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1.5 text-[10px] leading-none text-background"
                aria-label={unreadLabel ?? undefined}
              >
                {unread > 99 ? '99+' : unread}
              </span>
            ) : null}
          </span>
        </span>
        <span className="mt-1 block text-2 text-muted-foreground">
          {description}
        </span>
      </span>
    </>
  );

  if (afterTitle) {
    return (
      <div className={cn(className, 'relative')}>
        <button
          type="button"
          aria-pressed={selected}
          data-testid={`inbox-filter-${filter}`}
          onClick={() => onSelect(filter)}
          aria-label={title}
          className="absolute inset-0"
        />
        <Icon
          className="pointer-events-none relative mt-0.5 size-4 shrink-0 text-foreground"
          strokeWidth={1.5}
          aria-hidden
        />
        <span className="pointer-events-none relative min-w-0 flex-1">
          <span className="flex items-center gap-3">
            <span className="flex min-w-0 flex-1 items-center gap-1">
              <span
                className={cn(
                  'pointer-events-none min-w-0 truncate text-3 text-foreground',
                  selected && 'font-medium',
                )}
              >
                {title}
              </span>
              {afterTitle}
            </span>
            <span className="pointer-events-none ml-auto flex shrink-0 items-center gap-2">
              {total > 0 ? (
                <span className="text-1 text-muted-foreground">{total}</span>
              ) : null}
              {unread > 0 ? (
                <span
                  className="grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1.5 text-[10px] leading-none text-background"
                  aria-label={unreadLabel ?? undefined}
                >
                  {unread > 99 ? '99+' : unread}
                </span>
              ) : null}
            </span>
          </span>
          <span className="pointer-events-none mt-1 block text-2 text-muted-foreground">
            {description}
          </span>
        </span>
      </div>
    );
  }

  return (
    <button
      type="button"
      aria-pressed={selected}
      data-testid={`inbox-filter-${filter}`}
      onClick={() => onSelect(filter)}
      className={className}
    >
      {content}
    </button>
  );
}

function SpaceFilters({
  value,
  counts,
  listedCounts,
  onChange,
}: {
  value: InboxFilter;
  counts: FilterCounts;
  listedCounts: FilterCounts;
  onChange: (filter: InboxFilter) => void;
}) {
  const t = useTranslations('Connections');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!SPACE_MENU.has(value)) setOpen(false);
  }, [value]);
  return (
    <div>
      <FilterRow
        filter="spaces"
        selected={value === 'spaces'}
        counts={counts}
        onSelect={(filter) => {
          setOpen(true);
          onChange(filter);
        }}
        afterTitle={
          <button
            type="button"
            className="pointer-events-auto relative z-10 inline-flex size-4 shrink-0 items-center justify-center text-neutral-9 hover:text-foreground"
            aria-expanded={open}
            aria-controls="inbox-space-filters"
            aria-label={t('inbox.spacesTitle')}
            data-testid="inbox-spaces-toggle"
            onClick={(event) => {
              event.stopPropagation();
              setOpen((current) => !current);
            }}
            onKeyDown={(event) => event.stopPropagation()}
          >
            {open ? (
              <ChevronDown className="size-4" strokeWidth={1.5} aria-hidden />
            ) : (
              <ChevronRight className="size-4" strokeWidth={1.5} aria-hidden />
            )}
          </button>
        }
      />
      {open ? (
        <div id="inbox-space-filters">
          {SPACE_FILTERS.filter((filter) =>
            inboxFilterIsListed(filter, listedCounts[filter]),
          ).map((filter) => (
            <FilterRow
              key={filter}
              filter={filter}
              selected={value === filter}
              counts={counts}
              onSelect={onChange}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Categories for a space's messages screen: All, Direct, Groups, Channels.
 * Direct and groups stay. Channels are already limited to this space.
 */
export function SpaceInboxCategories({
  value,
  counts,
  onChange,
}: {
  value: MobileInboxTab;
  counts: Record<MobileInboxTab, number>;
  onChange: (tab: MobileInboxTab) => void;
}) {
  const t = useTranslations('Connections');
  const labelFor = (tab: MobileInboxTab) =>
    tab === 'all'
      ? t('inbox.tabAll')
      : tab === 'direct'
      ? t('inbox.directTitle')
      : tab === 'groups'
      ? t('groups')
      : t('inbox.roomsTitle');
  return (
    <div
      role="tablist"
      aria-label={t('inbox.filterLabel')}
      className="flex flex-col"
    >
      {MOBILE_INBOX_TABS.map((tab) => {
        const selected = value === tab;
        const Icon = SPACE_CATEGORY_ICONS[tab];
        const label = labelFor(tab);
        const count = counts[tab];
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={selected}
            data-testid={`space-inbox-category-${tab}`}
            onClick={() => onChange(tab)}
            className={cn(
              'flex items-center gap-3 border-l-2 border-transparent px-3 py-3 text-left text-2 text-muted-foreground',
              selected && 'border-foreground bg-neutral-3 text-foreground',
            )}
          >
            <Icon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {count > 0 ? (
              <span className="shrink-0 text-1 text-muted-foreground">
                {count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Everywhere or this space's messages. Shown on the space messages screen
 * and in the chat side panel, in Focus on iPad and web as well as on a phone,
 * so both lists follow the same choice.
 */
export function MobileMessagesScopeChoice({
  value,
  onChange,
  spaceLabel,
  counts,
}: {
  value: MobileMessagesScope;
  onChange: (scope: MobileMessagesScope) => void;
  /** This space's wording, such as "This Community". */
  spaceLabel?: string;
  counts: Record<MobileMessagesScope, number>;
}) {
  const t = useTranslations('Connections');
  const options: Array<{ value: MobileMessagesScope; label: string }> = [
    { value: 'space', label: spaceLabel?.trim() || t('inbox.scopeSpace') },
    { value: 'all', label: t('inbox.allTitle') },
  ];
  return (
    <div
      role="group"
      aria-label={t('inbox.scopeLabel')}
      className="flex w-full border border-border bg-neutral-3"
    >
      {options.map((option) => {
        const selected = value === option.value;
        const count = counts[option.value];
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            aria-label={`${option.label}, ${count}`}
            data-testid={`messages-scope-${option.value}`}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-2 py-2 text-2 text-foreground',
              selected ? 'bg-background font-medium' : 'bg-transparent',
            )}
          >
            <span className="max-w-full text-balance text-center leading-tight">
              {option.label}
            </span>
            <span className="text-1 leading-none text-muted-foreground tabular-nums">
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Phone categories. They sit on the conversation list, not on a screen before it. */
export function MessagesInboxMobileTabs({
  value,
  counts,
  onChange,
}: {
  value: MobileInboxTab;
  counts: Record<MobileInboxTab, number>;
  onChange: (tab: MobileInboxTab) => void;
}) {
  const t = useTranslations('Connections');
  const labelFor = (tab: MobileInboxTab) =>
    tab === 'all'
      ? t('inbox.tabAll')
      : tab === 'direct'
      ? t('inbox.directTitle')
      : tab === 'groups'
      ? t('groups')
      : t('inbox.roomsTitle');
  return (
    <div
      role="tablist"
      aria-label={t('inbox.filterLabel')}
      className="flex w-full border border-border bg-neutral-3 lg:hidden"
    >
      {MOBILE_INBOX_TABS.map((tab) => {
        const selected = value === tab;
        const label = labelFor(tab);
        const count = counts[tab];
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-label={`${label}, ${count}`}
            data-testid={`inbox-mobile-tab-${tab}`}
            onClick={() => onChange(tab)}
            className={cn(
              'flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-2 text-2 text-foreground',
              selected ? 'bg-background font-medium' : 'bg-transparent',
            )}
          >
            <span className="max-w-full truncate leading-tight">{label}</span>
            <span className="text-1 leading-none text-muted-foreground tabular-nums">
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function MessagesInboxFilters({
  value,
  counts,
  listedCounts = counts,
  onChange,
}: {
  value: InboxFilter;
  counts: FilterCounts;
  /** Unsearched totals for which groups stay in the menu. Defaults to `counts`. */
  listedCounts?: FilterCounts;
  onChange: (filter: InboxFilter) => void;
}) {
  const t = useTranslations('Connections');
  return (
    <nav aria-label={t('inbox.filterLabel')} className="min-w-0 lg:w-full">
      <div className="border border-border bg-background">
        {TOP_FILTERS.map((filter) =>
          filter === 'spaces' ? (
            <SpaceFilters
              key={filter}
              value={value}
              counts={counts}
              listedCounts={listedCounts}
              onChange={onChange}
            />
          ) : (
            <FilterRow
              key={filter}
              filter={filter}
              selected={value === filter}
              counts={counts}
              onSelect={onChange}
            />
          ),
        )}
      </div>
    </nav>
  );
}
