'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  sortMemberHomeSpaces,
  type MemberHomeSpace,
} from '@hypha-platform/core/member-home-feed';
import {
  getDhoPathOverview,
  readRecentSpaceSlugs,
  subscribeRecentSpaceSlugs,
} from '@hypha-platform/epics';
import type { Locale } from '@hypha-platform/i18n';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { HOME_ACTION_TEXT, HomeSpaceLogo } from './home-ui';

export const HOME_SPACE_FILTER_ID = 'home-space-filter';

/** Logo tiles in the row before the rest move under "+N". */
export const HOME_SPACE_TILES = 7;

function useRecentSpaceSlugs(): string[] {
  const [slugs, setSlugs] = useState<string[]>([]);
  useEffect(() => {
    setSlugs(readRecentSpaceSlugs());
    return subscribeRecentSpaceSlugs(setSlugs);
  }, []);
  return slugs;
}

/**
 * The spaces that get a tile, and the ones under "+N". The most recently used
 * lead; a chosen space always has a tile, so the filter in force is on screen.
 */
export function splitHomeSpaceTiles<T extends { slug: string }>(
  ordered: readonly T[],
  selected: ReadonlySet<string>,
  tiles: number = HOME_SPACE_TILES,
): { tiles: T[]; more: T[] } {
  const lead = ordered.slice(0, tiles);
  const rest = ordered.slice(tiles);
  return {
    tiles: [...lead, ...rest.filter((space) => selected.has(space.slug))],
    more: rest.filter((space) => !selected.has(space.slug)),
  };
}

const TILE =
  'inline-flex size-[38px] shrink-0 items-center justify-center border bg-card transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';

function GoToSpace({ lang, slug }: { lang: Locale; slug: string }) {
  const t = useTranslations('HomeFeed');
  return (
    <Link
      href={getDhoPathOverview(lang, slug)}
      className={cn(
        HOME_ACTION_TEXT,
        'inline-flex items-center gap-1 text-foreground hover:underline',
      )}
    >
      {t('goToSpace')}
      <ArrowRight className="size-3" strokeWidth={1.5} aria-hidden />
    </Link>
  );
}

/**
 * The member's spaces as a row of logo tiles that filter Home: ALL SPACES
 * clears the filter, a tile adds or removes its space, and "+N" opens the
 * rest. Pointing at a tile names the space and links to it; a chosen space is
 * also listed under the row with the same link, which is how a touch screen
 * reaches it.
 */
export function HomeSpaceFilter({
  lang,
  spaces,
  selected,
  onChange,
}: {
  lang: Locale;
  spaces: MemberHomeSpace[];
  /** Slugs of the chosen spaces. Empty means every space. */
  selected: ReadonlySet<string>;
  onChange: (selected: Set<string>) => void;
}) {
  const t = useTranslations('HomeFeed');
  const recent = useRecentSpaceSlugs();
  const ordered = useMemo(
    () => sortMemberHomeSpaces(spaces, recent),
    [spaces, recent],
  );
  const { tiles, more } = useMemo(
    () => splitHomeSpaceTiles(ordered, selected),
    [ordered, selected],
  );
  const chosen = ordered.filter((space) => selected.has(space.slug));
  const toggle = (slug: string) => {
    const next = new Set(selected);
    if (next.has(slug)) next.delete(slug);
    else next.add(slug);
    onChange(next);
  };
  return (
    <section
      className="flex min-w-0 flex-col gap-3 border-b border-border pb-6"
      aria-label={t('filterBySpace')}
      data-testid={HOME_SPACE_FILTER_ID}
    >
      <TooltipProvider delayDuration={200}>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={selected.size === 0}
            onClick={() => onChange(new Set())}
            className={cn(
              HOME_ACTION_TEXT,
              'inline-flex h-[38px] shrink-0 items-center border px-3.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
              selected.size === 0
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-foreground hover:border-foreground/40',
            )}
            data-testid="home-space-filter-all"
          >
            {t('allSpacesCount', { count: spaces.length })}
          </button>
          {tiles.map((space) => {
            const on = selected.has(space.slug);
            return (
              <Tooltip key={space.id}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={t('filterSpace', { space: space.title })}
                    onClick={() => toggle(space.slug)}
                    className={cn(
                      TILE,
                      on
                        ? 'border-foreground ring-1 ring-foreground'
                        : 'border-border hover:border-foreground/40',
                    )}
                    data-testid="home-space-tile"
                    data-space={space.slug}
                  >
                    <HomeSpaceLogo
                      logo={space.logo}
                      title={space.title}
                      size={26}
                    />
                  </button>
                </TooltipTrigger>
                <TooltipContent
                  side="bottom"
                  className="flex flex-col gap-1.5 rounded-none px-3 py-2"
                >
                  <span className="text-[13px] font-medium text-foreground">
                    {space.title}
                  </span>
                  <GoToSpace lang={lang} slug={space.slug} />
                </TooltipContent>
              </Tooltip>
            );
          })}
          {more.length > 0 ? (
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label={t('moreSpaces', { count: more.length })}
                  className={cn(
                    TILE,
                    'border-border text-[12px] tabular-nums text-muted-foreground hover:border-foreground/40 hover:text-foreground',
                  )}
                  data-testid="home-space-filter-more"
                >
                  +{more.length}
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                sideOffset={6}
                className="max-h-[min(22rem,60vh)] w-[min(20rem,calc(100vw-2rem))] overflow-y-auto rounded-none border-border bg-background p-1.5 text-foreground shadow-none"
              >
                <ul className="flex min-w-0 flex-col">
                  {more.map((space) => (
                    <li key={space.id}>
                      <button
                        type="button"
                        onClick={() => toggle(space.slug)}
                        className="flex w-full min-w-0 items-center gap-2.5 px-2 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        data-testid="home-space-more-option"
                        data-space={space.slug}
                      >
                        <HomeSpaceLogo
                          logo={space.logo}
                          title={space.title}
                          size={22}
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {space.title}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </PopoverContent>
            </Popover>
          ) : null}
        </div>
      </TooltipProvider>
      {chosen.length > 0 ? (
        <ul
          className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2"
          aria-label={t('chosenSpaces')}
          data-testid="home-space-filter-chosen"
        >
          {chosen.map((space) => (
            <li
              key={space.id}
              className="flex min-w-0 items-center gap-2 text-[12px] text-foreground"
            >
              <Check
                className="size-3 shrink-0 text-muted-foreground"
                strokeWidth={1.5}
                aria-hidden
              />
              <span className="min-w-0 truncate font-medium">
                {space.title}
              </span>
              <GoToSpace lang={lang} slug={space.slug} />
              <button
                type="button"
                onClick={() => toggle(space.slug)}
                aria-label={t('removeSpaceFilter', { space: space.title })}
                className="inline-flex size-5 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <X className="size-3" strokeWidth={1.5} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
