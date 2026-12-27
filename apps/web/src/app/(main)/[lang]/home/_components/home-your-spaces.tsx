'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, LayoutGrid } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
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

import { HomeSectionHeader, HomeSpaceLogo } from './home-ui';

export const YOUR_SPACES_ID = 'your-spaces';

function useRecentSpaceSlugs(): string[] {
  const [slugs, setSlugs] = useState<string[]>([]);
  useEffect(() => {
    setSlugs(readRecentSpaceSlugs());
    return subscribeRecentSpaceSlugs(setSlugs);
  }, []);
  return slugs;
}

/**
 * Member spaces in a sideways rail: four full cards and the fifth peeking at
 * the edge on desktop. Most recently interacted first. No SEE ALL.
 */
export function HomeYourSpaces({
  lang,
  spaces,
}: {
  lang: Locale;
  spaces: MemberHomeSpace[];
}) {
  const t = useTranslations('HomeFeed');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const recent = useRecentSpaceSlugs();
  const ordered = useMemo(
    () => sortMemberHomeSpaces(spaces, recent),
    [spaces, recent],
  );
  return (
    <section
      className="flex min-w-0 flex-col gap-3"
      aria-labelledby={YOUR_SPACES_ID}
    >
      <HomeSectionHeader
        id={YOUR_SPACES_ID}
        title={t('yourSpaces', { count: spaces.length })}
        icon={LayoutGrid}
      />
      <ul className="home-rail -mx-1 flex min-w-0 snap-x gap-4 overflow-x-auto px-1 pb-1">
        {ordered.map((space) => {
          const activity = space.lastActivityAt
            ? Date.parse(space.lastActivityAt)
            : Number.NaN;
          return (
            <li key={space.id} className="shrink-0 snap-start">
              <Link
                href={getDhoPathOverview(lang, space.slug)}
                className="group flex w-[260px] items-center gap-3 border border-border bg-card px-4 py-3.5 transition-colors hover:border-foreground/40 sm:w-[292px]"
                data-testid="home-space-card"
              >
                <HomeSpaceLogo
                  logo={space.logo}
                  title={space.title}
                  size={36}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[14px] font-semibold text-foreground">
                    {space.title}
                  </span>
                  <span className="truncate text-[12px] text-muted-foreground">
                    {Number.isFinite(activity)
                      ? t('spaceActive', {
                          time: format.relativeTime(new Date(activity), {
                            now,
                            style: 'narrow',
                          }),
                        })
                      : t('spaceNoActivity')}
                  </span>
                </span>
                <ChevronRight
                  className="size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground"
                  strokeWidth={1.5}
                  aria-hidden
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
