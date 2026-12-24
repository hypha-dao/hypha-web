'use client';

import {
  type CSSProperties,
  type ComponentType,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Link from 'next/link';
import { ChevronLeft, LayoutGrid } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useTranslations } from 'next-intl';
import {
  memberHomeSpaceMonogram,
  type MemberHomeSpaceFilterOption,
} from '@hypha-platform/core/member-home-feed';
import type { MemberSpaceLogo } from '@hypha-platform/core/member-intelligence';
import { resolveSpaceDisplayLogoUrl } from '@hypha-platform/epics';
import { Combobox, ExpandableToolbarSearch } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import './home-feed.css';

export const HOME_HEADING_FONT: CSSProperties = {
  fontFamily: 'var(--font-family-heading)',
};

/** Uppercase 11px tracked label used by SEE ALL, OPEN QUEST, ADD TO CALENDAR. */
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

/** Small hairline tag: proposal type, quest role, quest status. */
export function HomeTag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex shrink-0 items-center border border-border px-1.5 py-0.5 text-[9px] font-semibold uppercase leading-none tracking-[0.12em] text-muted-foreground">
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
}: {
  id: string;
  title: string;
  icon?: ComponentType<{ className?: string; strokeWidth?: number }>;
  seeAllHref?: string;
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
          {t('seeAll')}
        </Link>
      ) : null}
    </div>
  );
}

/**
 * Viewport height that shows `visible` whole items and `peek` pixels of the
 * next one. Null when the list has no more items than that, so it shows whole.
 */
export function homeScrollViewportHeight(
  items: ReadonlyArray<{ top: number; height: number }>,
  visible: number,
  peek: number,
): number | null {
  if (visible < 1 || items.length <= visible) return null;
  const last = items[visible - 1]!;
  return Math.ceil(last.top + last.height + peek);
}

/**
 * A clipped list with a paper fade at the bottom and a thin scrollbar. The
 * fade hides once the list is scrolled to its end or does not overflow.
 * With `visibleItems`, the height follows the rendered rows so exactly that
 * many show whole, with the next one peeking; when no more rows than that
 * render, the list is not capped. `maxHeight` holds until the rows are measured.
 */
export function HomeScrollList({
  maxHeight,
  visibleItems,
  peek = 48,
  children,
  className,
  label,
}: {
  maxHeight: number;
  visibleItems?: number;
  peek?: number;
  children: ReactNode;
  className?: string;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const [measured, setMeasured] = useState<number | 'fits' | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const update = () => {
      if (visibleItems) {
        const list = node.firstElementChild as HTMLElement | null;
        const rows = list ? (Array.from(list.children) as HTMLElement[]) : [];
        const height = homeScrollViewportHeight(
          rows.map((row) => ({
            top: row.offsetTop - (list?.offsetTop ?? 0),
            height: row.offsetHeight,
          })),
          visibleItems,
          peek,
        );
        setMeasured(height === null ? 'fits' : height > 0 ? height : null);
      }
      setMore(node.scrollTop + node.clientHeight < node.scrollHeight - 2);
    };
    update();
    node.addEventListener('scroll', update, { passive: true });
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(node);
    const list = node.firstElementChild;
    if (list) observer?.observe(list);
    // Polling can swap rows without changing the list's height, so the rows
    // are watched one by one, and added or removed rows trigger a measure.
    const rows = visibleItems && list ? list.children : null;
    if (rows) for (const row of Array.from(rows)) observer?.observe(row);
    const swaps =
      rows && list && typeof MutationObserver !== 'undefined'
        ? new MutationObserver((records) => {
            for (const record of records) {
              for (const added of Array.from(record.addedNodes)) {
                if (added instanceof Element) observer?.observe(added);
              }
              for (const removed of Array.from(record.removedNodes)) {
                if (removed instanceof Element) observer?.unobserve(removed);
              }
            }
            update();
          })
        : null;
    if (list) swaps?.observe(list, { childList: true });
    return () => {
      node.removeEventListener('scroll', update);
      observer?.disconnect();
      swaps?.disconnect();
    };
  }, [peek, visibleItems]);
  return (
    <div className={cn('relative min-w-0', className)}>
      <div
        ref={ref}
        role="region"
        aria-label={label}
        tabIndex={0}
        className="home-scroll relative overflow-y-auto focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        style={{
          maxHeight: measured === 'fits' ? undefined : measured ?? maxHeight,
        }}
      >
        {children}
      </div>
      {more ? (
        <div
          aria-hidden
          className="home-scroll-fade pointer-events-none absolute inset-x-0 bottom-0 h-9"
        />
      ) : null}
    </div>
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
