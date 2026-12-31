'use client';

import {
  type CSSProperties,
  type ComponentType,
  type ReactNode,
  useMemo,
  useState,
} from 'react';
import Link from 'next/link';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { useTranslations } from 'next-intl';
import type {
  HomeWidgetKey,
  HomeWidgetSlot,
} from '@hypha-platform/core/home-layout';
import {
  memberHomeLoadMore,
  memberHomeSpaceMonogram,
  type MemberHomeSpaceFilterOption,
} from '@hypha-platform/core/member-home-feed';
import type { MemberSpaceLogo } from '@hypha-platform/core/member-intelligence';
import { resolveSpaceDisplayLogoUrl } from '@hypha-platform/epics';
import {
  Combobox,
  ExpandableToolbarSearch,
  ScrollableTabsList,
  Tabs,
  TabsTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import './home-feed.css';

export const HOME_HEADING_FONT: CSSProperties = {
  fontFamily: 'var(--font-family-heading)',
};

/** Uppercase 11px tracked label used by SEE ALL, LOAD MORE, ADD TO CALENDAR. */
export const HOME_ACTION_TEXT =
  'text-[11px] font-semibold uppercase leading-none tracking-[0.12em]';

/** Same width as the 1440 mock: 1312px content inside the main column. */
export const HOME_CONTENT = 'mx-auto w-full min-w-0 max-w-[1312px]';

const MONOGRAM_TONES = [
  '#1c4a38',
  '#2b3a55',
  '#5a3a2e',
  '#3a3f4b',
  '#4a3a5c',
  '#2e4a4a',
] as const;

function monogramTone(title: string): string {
  let hash = 0;
  for (const char of title) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return MONOGRAM_TONES[Math.abs(hash) % MONOGRAM_TONES.length]!;
}

/** The space's own mark, or a square craft monogram when it has none. */
export function HomeSpaceLogo({
  logo,
  title,
  size,
  className,
}: {
  logo: MemberSpaceLogo | null | undefined;
  title: string;
  size: number;
  className?: string;
}) {
  const { resolvedTheme } = useTheme();
  const url = resolveSpaceDisplayLogoUrl(
    logo
      ? {
          logoUrl: logo.logoUrl,
          ecosystemLogoUrlLight: logo.ecosystemLogoUrlLight,
          ecosystemLogoUrlDark: logo.ecosystemLogoUrlDark,
        }
      : null,
    resolvedTheme === 'dark' ? 'dark' : 'light',
  );
  // A failure only rules out that URL; a theme switch or new logo is tried.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (url && url !== failedUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt=""
        aria-hidden
        className={cn('shrink-0 object-contain', className)}
        style={{ width: size, height: size }}
        onError={() => setFailedUrl(url)}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center font-semibold uppercase leading-none tracking-[0.04em] text-white',
        className,
      )}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(7, Math.round(size * 0.36)),
        backgroundColor: monogramTone(title),
      }}
    >
      {memberHomeSpaceMonogram(title)}
    </span>
  );
}

/** Space mark and name, the identity line on every Home row. */
export function HomeSpaceLine({
  logo,
  title,
  size,
  className,
  textClassName,
}: {
  logo: MemberSpaceLogo | null | undefined;
  title: string;
  size: number;
  className?: string;
  textClassName?: string;
}) {
  return (
    <span className={cn('flex min-w-0 items-center gap-2', className)}>
      <HomeSpaceLogo logo={logo} title={title} size={size} />
      <span
        className={cn(
          'min-w-0 truncate text-[12px] text-muted-foreground',
          textClassName,
        )}
      >
        {title}
      </span>
    </span>
  );
}

export type HomeTagTone = 'neutral' | 'quest' | 'milestone' | 'task';

/**
 * The colours of the shared outline Badge (`border-*-8/70 text-*-11`), one
 * scale per kind of adventure: quest on info (sky), milestone on warning
 * (amber), task on success (green). Step 11 is the scale's text step in
 * light and dark. A coloured tag keeps the card surface under it, so its
 * contrast is the same on a hovered or selected row. Neutral is the hairline
 * tag every other pill uses.
 */
const HOME_TAG_TONE: Record<HomeTagTone, string> = {
  neutral: 'border-border text-muted-foreground',
  quest: 'border-info-8/70 bg-background-2 text-info-11',
  milestone: 'border-warning-8/70 bg-background-2 text-warning-11',
  task: 'border-success-8/70 bg-background-2 text-success-11',
};

/**
 * Small hairline tag: proposal type, quest role, quest status. The kind of an
 * adventure (quest, milestone, task) takes its own colour through `tone`.
 */
export function HomeTag({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: HomeTagTone;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center border px-1.5 py-0.5 text-[9px] font-semibold uppercase leading-none tracking-[0.12em]',
        HOME_TAG_TONE[tone],
      )}
      data-tone={tone === 'neutral' ? undefined : tone}
    >
      {children}
    </span>
  );
}

/**
 * Section title with its total count in brackets. The heading carries the
 * section's stable id so `#proposals` and the rest link straight to it.
 */
export function HomeSectionHeader({
  id,
  title,
  icon: Icon,
  seeAllHref,
  seeAllLabel,
}: {
  id: string;
  title: string;
  icon?: ComponentType<{ className?: string; strokeWidth?: number }>;
  seeAllHref?: string;
  /** Replaces SEE ALL, for a link that goes somewhere else (EXPLORE). */
  seeAllLabel?: string;
}) {
  const t = useTranslations('HomeFeed');
  return (
    <div className="flex min-w-0 items-center gap-3">
      <h2
        id={id}
        className="flex min-w-0 flex-1 scroll-mt-24 items-center gap-2 text-[20px] font-normal leading-tight text-foreground"
        style={HOME_HEADING_FONT}
      >
        {Icon ? (
          <Icon className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden />
        ) : null}
        <span className="min-w-0 truncate">{title}</span>
      </h2>
      {seeAllHref ? (
        <Link
          href={seeAllHref}
          className={cn(
            HOME_ACTION_TEXT,
            'shrink-0 text-foreground hover:underline',
          )}
        >
          {seeAllLabel ?? t('seeAll')}
        </Link>
      ) : null}
    </div>
  );
}

/** Rows a Home list shows before "Load more", and how many each press adds. */
export const HOME_LIST_INITIAL = 3;
export const HOME_LOAD_MORE_STEP = 10;

/**
 * A Home widget: its heading (with the stable id `#waiting-on-you` and the
 * rest link to), one line that says what it lists, and the list.
 */
export function HomeWidget({
  id,
  widget,
  slot,
  title,
  icon,
  subtitle,
  seeAllHref,
  seeAllLabel,
  children,
}: {
  id: string;
  widget: HomeWidgetKey;
  slot: HomeWidgetSlot;
  title: string;
  icon?: ComponentType<{ className?: string; strokeWidth?: number }>;
  subtitle?: string;
  seeAllHref?: string;
  seeAllLabel?: string;
  children: ReactNode;
}) {
  return (
    <section
      className="flex min-w-0 flex-col gap-3"
      aria-labelledby={id}
      data-testid={`home-widget-${widget}`}
      data-home-slot={slot}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <HomeSectionHeader
          id={id}
          title={title}
          icon={icon}
          seeAllHref={seeAllHref}
          seeAllLabel={seeAllLabel}
        />
        {subtitle ? (
          <p className="text-[12px] text-muted-foreground">{subtitle}</p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

const HOME_ROW =
  'home-row craft-card-interactive group relative -mt-px flex w-full min-w-0 items-center gap-4 text-left hover:z-[1] focus-visible:z-[2] focus-visible:outline-none data-[selected=true]:z-[1]';

/**
 * Rows share their hairline: each one sits a pixel over the row above, and
 * the list makes room for the first. A hovered row shows its full border.
 */
export const HOME_ROW_LIST = 'flex min-w-0 flex-col pt-px';

/**
 * One clickable row of a Home list: the whole row is the link or the button,
 * with the platform card hover and a quiet chevron. No buttons inside it.
 */
export function HomeRow({
  href,
  newTab = false,
  onClick,
  selected = false,
  slot,
  testId,
  label,
  children,
}: {
  /** A link row. Without it the row is a button that calls `onClick`. */
  href?: string;
  newTab?: boolean;
  onClick?: () => void;
  /** The row whose panel is open beside the list. */
  selected?: boolean;
  slot: HomeWidgetSlot;
  testId: string;
  /** Accessible name, when the row's own text is not enough. */
  label?: string;
  children: ReactNode;
}) {
  const className = cn(
    HOME_ROW,
    slot === 'rail' ? 'gap-3 px-4 py-3.5' : 'px-5 py-4',
  );
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-2">{children}</span>
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground group-data-[selected=true]:text-foreground"
        strokeWidth={1.5}
        aria-hidden
      />
    </>
  );
  if (href) {
    return (
      <Link
        href={href}
        target={newTab ? '_blank' : undefined}
        rel={newTab ? 'noopener noreferrer' : undefined}
        aria-label={label}
        data-testid={testId}
        className={className}
      >
        {body}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={selected || undefined}
      data-selected={selected ? 'true' : undefined}
      data-testid={testId}
      className={className}
    >
      {body}
    </button>
  );
}

/** The line above a row's title: space, tag, time. Wraps on a narrow column. */
export function HomeRowMeta({ children }: { children: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[12px] text-muted-foreground">
      {children}
    </span>
  );
}

export function HomeRowTitle({
  slot,
  children,
}: {
  slot: HomeWidgetSlot;
  children: ReactNode;
}) {
  return (
    <span
      data-testid="home-row-title"
      className={cn(
        'line-clamp-2 min-w-0 font-medium text-foreground',
        slot === 'rail' ? 'text-[14px] leading-snug' : 'text-[15px]',
      )}
    >
      {children}
    </span>
  );
}

/** A thin bar and what it counts: tasks done, or the milestone reached. */
export function HomeRowProgress({
  percent,
  label,
  slot,
}: {
  percent: number;
  label: string;
  slot: HomeWidgetSlot;
}) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span
        className={cn(
          'block h-1 shrink-0 overflow-hidden bg-secondary',
          slot === 'rail' ? 'w-20' : 'w-[180px] max-w-[40%]',
        )}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <span
          className="block h-full bg-primary"
          style={{ width: `${percent}%` }}
        />
      </span>
      <span className="min-w-0 truncate text-[12px] text-muted-foreground">
        {label}
      </span>
    </span>
  );
}

/**
 * A Home list that shows a few whole rows and grows with LOAD N MORE. No
 * clipped scroll box: every row on screen is whole, and the footer says how
 * many of the total are showing. `resetKey` (a filter) starts it over.
 *
 * A list the server pages gives `total` (every matching row, read or not) and
 * `onLoadMore`: when the next step needs rows that are not here yet, the
 * list asks for them and shows them as they arrive.
 */
export function HomeLoadMoreList<T>({
  items,
  itemKey,
  renderItem,
  label,
  initial = HOME_LIST_INITIAL,
  step = HOME_LOAD_MORE_STEP,
  resetKey = '',
  framed = false,
  cards = false,
  pending = false,
  total,
  onLoadMore,
  loadingMore = false,
}: {
  items: readonly T[];
  itemKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  /** Names the list for assistive tech. */
  label: string;
  initial?: number;
  step?: number;
  resetKey?: string;
  /** Rows without their own border, inside one frame (the Calls rows). */
  framed?: boolean;
  /** Cards with a gap between them (the SEE ALL signals). */
  cards?: boolean;
  /** More items are still being read: no footer, its total would be wrong. */
  pending?: boolean;
  /** Every row of the list, when `items` holds only the ones read so far. */
  total?: number;
  /** Read the next rows from the server. */
  onLoadMore?: () => void;
  /** The next rows are on their way. */
  loadingMore?: boolean;
}) {
  const t = useTranslations('HomeFeed');
  const [state, setState] = useState({ shown: initial, resetKey });
  const shown = state.resetKey === resetKey ? state.shown : initial;
  const count = Math.max(total ?? items.length, items.length);
  // Rows on screen: never more than were read.
  const visible = memberHomeLoadMore(items.length, shown, step).visible;
  const next = memberHomeLoadMore(count, visible, step).next;
  const canCollapse = next === 0 && visible > initial;
  return (
    <div className="flex min-w-0 flex-col" data-testid="home-load-more-list">
      <ul
        aria-label={label}
        className={
          cards
            ? 'flex min-w-0 flex-col gap-2'
            : framed
            ? 'flex min-w-0 flex-col border border-border bg-card px-4 sm:px-5'
            : HOME_ROW_LIST
        }
      >
        {items.slice(0, visible).map((item) => (
          <li
            key={itemKey(item)}
            className={
              cards
                ? 'block min-w-0'
                : framed
                ? 'block border-b border-border last:border-b-0 [&>*]:border-b-0'
                : 'contents'
            }
          >
            {renderItem(item)}
          </li>
        ))}
      </ul>
      {count > initial && !pending ? (
        <div
          className={cn(
            'flex min-w-0 items-center justify-between gap-3 border border-border bg-muted/40 px-5 py-3',
            cards ? 'mt-2' : '-mt-px',
          )}
        >
          <p
            className="text-[12px] text-muted-foreground"
            aria-live="polite"
            data-testid="home-load-more-count"
          >
            {t('showingCount', { shown: visible, total: count })}
          </p>
          {next > 0 ? (
            <button
              type="button"
              disabled={loadingMore}
              aria-busy={loadingMore}
              onClick={() => {
                const target = visible + next;
                setState({ shown: target, resetKey });
                if (target > items.length) onLoadMore?.();
              }}
              className={cn(
                HOME_ACTION_TEXT,
                'inline-flex items-center gap-1.5 text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50 disabled:hover:no-underline',
              )}
              data-testid="home-load-more"
            >
              {t('loadMore', { count: next })}
              <ArrowDown className="size-3" strokeWidth={1.5} aria-hidden />
            </button>
          ) : canCollapse ? (
            <button
              type="button"
              onClick={() => setState({ shown: initial, resetKey })}
              className={cn(
                HOME_ACTION_TEXT,
                'inline-flex items-center gap-1.5 text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
              )}
              data-testid="home-show-less"
            >
              {t('showLess')}
              <ArrowUp className="size-3" strokeWidth={1.5} aria-hidden />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The filter above a Home list, with a count on each choice. The same switch
 * tabs as the My adventures page and the space screens.
 */
export function HomeFilterTabs<K extends string>({
  value,
  onChange,
  tabs,
  label,
  testId,
}: {
  value: K;
  onChange: (value: K) => void;
  tabs: ReadonlyArray<{ key: K; label: string; count?: number }>;
  label: string;
  testId: string;
}) {
  return (
    <Tabs
      value={value}
      onValueChange={(next) => {
        const tab = tabs.find((candidate) => candidate.key === next);
        if (tab) onChange(tab.key);
      }}
      className="w-full min-w-0"
    >
      <ScrollableTabsList
        triggerVariant="switch"
        aria-label={label}
        data-testid={testId}
      >
        {tabs.map((tab) => (
          <TabsTrigger
            key={tab.key}
            value={tab.key}
            variant="switch"
            data-testid={`${testId}-${tab.key}`}
          >
            <span className="inline-flex items-center gap-1">
              <span>{tab.label}</span>
              {tab.count == null ? null : (
                <span className="text-xs tabular-nums text-muted-foreground">
                  ({tab.count})
                </span>
              )}
            </span>
          </TabsTrigger>
        ))}
      </ScrollableTabsList>
    </Tabs>
  );
}

/** What a widget says when it has nothing to list, with an optional way on. */
export function HomeWidgetEmpty({
  children,
  action,
  testId,
}: {
  children: ReactNode;
  action?: ReactNode;
  testId?: string;
}) {
  return (
    <div
      className="flex min-w-0 flex-col items-center gap-3 border border-border bg-card px-5 py-7 text-center"
      data-testid={testId}
    >
      <p className="text-[13px] text-muted-foreground">{children}</p>
      {action ?? null}
    </div>
  );
}

/** A quiet text action: CLEAR FILTER, EXPLORE NETWORK. A link or a button. */
export function HomeTextAction({
  href,
  onClick,
  children,
}: {
  href?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  const className = cn(
    HOME_ACTION_TEXT,
    'inline-flex items-center gap-1.5 text-foreground hover:underline',
  );
  return href ? (
    <Link href={href} className={className}>
      {children}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {children}
    </button>
  );
}

/** Written default for a list that failed: the section stays, with a retry. */
export function HomeSectionError({
  section,
  onRetry,
}: {
  section: string;
  onRetry: () => void;
}) {
  const t = useTranslations('HomeFeed');
  return (
    <div
      role="alert"
      className="flex min-w-0 flex-wrap items-center justify-between gap-3 border border-border bg-card px-5 py-4"
    >
      <p className="text-[13px] text-muted-foreground">
        {t('couldNotLoad', { section })}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className={cn(HOME_ACTION_TEXT, 'text-foreground hover:underline')}
      >
        {t('retry')}
      </button>
    </div>
  );
}

/** Three skeleton rows at the section's row height. */
export function HomeRowsSkeleton({
  rows = 3,
  rowHeight,
}: {
  rows?: number;
  rowHeight: number;
}) {
  return (
    <div className="flex flex-col border border-border bg-card" aria-hidden>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="flex flex-col justify-center gap-2 border-b border-border px-5 last:border-b-0"
          style={{ height: rowHeight }}
        >
          <div className="h-3 w-1/4 animate-pulse bg-muted" />
          <div className="h-3.5 w-1/2 animate-pulse bg-muted" />
          <div className="h-3 w-1/3 animate-pulse bg-muted" />
        </div>
      ))}
    </div>
  );
}

/** Centered empty state inside the list frame (designed for Proposals on frame 02). */
export function HomeEmptyCard({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-3 border border-border bg-card px-6 py-8 text-center">
      <p className="text-[16px] text-foreground" style={HOME_HEADING_FONT}>
        {title}
      </p>
      {body ? (
        <p className="max-w-[56ch] text-[12px] text-muted-foreground">{body}</p>
      ) : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}

/**
 * Takes the place of a Home button for a feature that is not built yet: the
 * same size as `HomeOutlineLink`, muted, and not interactive.
 */
export function HomeComingSoon({ children }: { children: ReactNode }) {
  return (
    <span
      className={cn(
        HOME_ACTION_TEXT,
        'inline-flex h-10 cursor-default select-none items-center justify-center border border-border bg-muted/50 px-4 text-muted-foreground',
      )}
      data-testid="home-coming-soon"
    >
      {children}
    </span>
  );
}

/** Outline square button with tracked uppercase text, as a link. */
export function HomeOutlineLink({
  href,
  children,
  target,
}: {
  href: string;
  children: ReactNode;
  target?: '_blank';
}) {
  return (
    <Link
      href={href}
      target={target}
      rel={target ? 'noopener noreferrer' : undefined}
      className={cn(
        HOME_ACTION_TEXT,
        'inline-flex h-10 items-center justify-center border border-border bg-card px-4 text-foreground transition-colors hover:border-foreground',
      )}
    >
      {children}
    </Link>
  );
}

/** BACK TO HOME, the page title with its count, a subtitle and the filters. */
export function HomeSeeAllHeader({
  lang,
  title,
  subtitle,
  toolbar,
  backHref,
}: {
  lang: string;
  title: string;
  subtitle: string;
  toolbar?: ReactNode;
  backHref?: string;
}) {
  const t = useTranslations('HomeFeed');
  return (
    <header className="flex min-w-0 flex-col gap-3">
      <Link
        href={backHref ?? `/${lang}/home`}
        className={cn(
          HOME_ACTION_TEXT,
          'inline-flex w-fit items-center gap-1.5 text-foreground hover:underline',
        )}
      >
        <ChevronLeft className="size-3.5" strokeWidth={1.5} aria-hidden />
        {t('backToHome')}
      </Link>
      <h1
        className="mt-3 text-[28px] font-normal leading-tight text-foreground sm:text-[32px]"
        style={HOME_HEADING_FONT}
      >
        {title}
      </h1>
      <p className="text-[13px] text-muted-foreground">{subtitle}</p>
      {toolbar ? <div className="pt-1">{toolbar}</div> : null}
    </header>
  );
}

const ALL_SPACES = '__all-spaces__';

/**
 * Search and space filter for the SEE ALL pages: the toolbar search used on
 * Signals, Quests and Agreements, and a searchable space picker that lists
 * every member space with its row count, so it stays usable with 80+ spaces.
 */
export function HomeSeeAllFilters({
  query,
  onQueryChange,
  searchPlaceholder,
  spaces,
  total,
  selected,
  onSelect,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  searchPlaceholder: string;
  spaces: MemberHomeSpaceFilterOption[];
  total: number;
  selected: string | null;
  onSelect: (slug: string | null) => void;
}) {
  const t = useTranslations('HomeFeed');
  const tCommon = useTranslations('Common');
  const options = useMemo(
    () => [
      { value: ALL_SPACES, label: t('allSpaces'), count: total, logo: null },
      ...spaces.map((space) => ({
        value: space.slug,
        label: space.title,
        searchText: `${space.title} ${space.slug}`,
        count: space.count,
        logo: space.logo,
      })),
    ],
    [spaces, t, total],
  );
  const renderOption = (option: {
    value: string;
    label: string;
    count?: number;
    logo?: MemberSpaceLogo | null;
  }) => (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      {option.value === ALL_SPACES ? (
        <LayoutGrid
          className="size-5 shrink-0 p-0.5 text-muted-foreground"
          strokeWidth={1.5}
          aria-hidden
        />
      ) : (
        <HomeSpaceLogo logo={option.logo} title={option.label} size={20} />
      )}
      <span className="min-w-0 flex-1 truncate text-left">{option.label}</span>
      <span
        className={cn(
          'shrink-0 text-[11px] tabular-nums',
          option.count ? 'text-foreground' : 'text-muted-foreground',
        )}
      >
        {option.count ?? 0}
      </span>
    </span>
  );
  return (
    <div
      className="relative flex w-full min-w-0 items-center gap-3"
      data-testid="home-see-all-toolbar"
    >
      <ExpandableToolbarSearch
        value={query}
        onChange={onQueryChange}
        placeholder={searchPlaceholder}
        ariaLabel={searchPlaceholder}
        closeLabel={tCommon('close')}
        testId="home-see-all-search"
      />
      <div
        role="group"
        aria-label={t('filterBySpace')}
        className="min-w-0 flex-1 sm:w-72 sm:flex-none sm:shrink-0"
        data-testid="home-see-all-space-filter"
      >
        <Combobox
          options={options}
          initialValue={selected ?? ALL_SPACES}
          onChange={(value) => onSelect(value === ALL_SPACES ? null : value)}
          allowEmptyChoice={false}
          searchPlaceholder={t('searchSpaces')}
          emptyListMessage={t('noSpacesFound')}
          className="h-10 min-h-10 w-full md:w-full"
          renderOption={renderOption}
          renderValue={(option) => (option ? renderOption(option) : null)}
        />
      </div>
    </div>
  );
}

/** Group title with its count: "Today 4", "Quests I'm leading 2". */
export function HomeGroupTitle({
  title,
  count,
  level = 2,
  id,
}: {
  title: string;
  count: number;
  /** 3 for a group inside a Home section, which has its own h2. */
  level?: 2 | 3;
  id?: string;
}) {
  const Heading = level === 3 ? 'h3' : 'h2';
  return (
    <Heading
      id={id}
      className={cn(
        'flex items-baseline gap-2 font-normal leading-tight text-foreground',
        level === 3 ? 'text-[15px]' : 'text-[20px]',
      )}
      style={HOME_HEADING_FONT}
    >
      {title}
      <span className="text-[11px] tabular-nums text-muted-foreground">
        {count}
      </span>
    </Heading>
  );
}
