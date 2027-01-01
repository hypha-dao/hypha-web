'use client';

import { LayoutGrid, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';
import type {
  MemberHomeRecommendations,
  MemberHomeRecommendedSpace,
} from '@hypha-platform/core/member-home-feed';
import { getDhoPathOverview } from '@hypha-platform/epics';
import { isSafeImageUrl } from '@hypha-platform/epics/safe-image-url';
import type { Locale } from '@hypha-platform/i18n';
import { cn } from '@hypha-platform/ui-utils';

import {
  HOME_HEADING_FONT,
  HomeOutlineLink,
  HomeSectionError,
  HomeSpaceLogo,
  HomeWidget,
} from './home-ui';
import { useHomeRecommendations } from './use-home-feed';

export const SPACES_FOR_YOU_ID = 'spaces-for-you';

const CARD_HEIGHT = 268;

function SuggestedSpaceCard({
  space,
  lang,
}: {
  space: MemberHomeRecommendedSpace;
  lang: Locale;
}) {
  const t = useTranslations('HomeFeed');
  return (
    <article
      className="flex min-w-0 flex-col border border-border bg-card"
      data-testid="home-suggested-space"
    >
      <div
        aria-hidden
        className="h-[68px] w-full bg-secondary bg-cover bg-center"
        style={
          space.leadImage && isSafeImageUrl(space.leadImage)
            ? { backgroundImage: `url("${encodeURI(space.leadImage)}")` }
            : undefined
        }
      />
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <HomeSpaceLogo logo={space.logo} title={space.title} size={24} />
          <h3
            className="min-w-0 truncate text-[15px] text-foreground"
            style={HOME_HEADING_FONT}
          >
            {space.title}
          </h3>
        </div>
        <p className="line-clamp-2 text-[12px] text-muted-foreground">
          {space.description}
        </p>
        <p className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
          <Users className="size-3" strokeWidth={1.5} aria-hidden />
          {t('memberCount', { count: space.memberCount })}
        </p>
        <div className="mt-auto pt-1">
          <HomeOutlineLink href={getDhoPathOverview(lang, space.slug)}>
            {t('viewSpace')}
          </HomeOutlineLink>
        </div>
      </div>
    </article>
  );
}

/**
 * Featured spaces: the spaces Home suggests (Hypha Platform, Hypha Energy and
 * Hypha Flywheel) that the member has not joined, as cards that open the
 * space. SEE ALL goes to Network, where every space can be explored.
 *
 * `suggested` is the slugs still to suggest, worked out from the member's own
 * spaces. Home leaves the widget out when it is empty: the member is in all of
 * them. It loads on its own, after Home.
 */
export function HomeSpacesWidget({
  lang,
  slot,
  suggested,
}: {
  lang: Locale;
  slot: HomeWidgetSlot;
  suggested: readonly string[];
}) {
  const { recommendations, error, retry } = useHomeRecommendations({
    enabled: suggested.length > 0,
  });
  return (
    <HomeSpacesWidgetView
      lang={lang}
      slot={slot}
      suggested={suggested}
      recommendations={recommendations}
      error={error}
      retry={retry}
    />
  );
}

export function HomeSpacesWidgetView({
  lang,
  slot,
  suggested,
  recommendations,
  error,
  retry,
}: {
  lang: Locale;
  slot: HomeWidgetSlot;
  suggested: readonly string[];
  /** What the server answered. Undefined until it has. */
  recommendations: MemberHomeRecommendations | undefined;
  error: unknown;
  retry: () => void;
}) {
  const t = useTranslations('HomeFeed');
  // The member's spaces are newer than the answer on hand right after they
  // join one: a space they are in is never suggested.
  const wanted = new Set(suggested);
  const spaces = (recommendations?.spaces ?? []).filter((space) =>
    wanted.has(space.slug),
  );
  // Nothing to suggest: no widget, not an empty one.
  if (suggested.length === 0) return null;
  if (recommendations && spaces.length === 0) return null;
  const grid = cn('grid min-w-0 gap-4', slot === 'main' && 'md:grid-cols-3');
  return (
    <HomeWidget
      id={SPACES_FOR_YOU_ID}
      widget="spaces-for-you"
      slot={slot}
      icon={LayoutGrid}
      title={t('spacesForYou', {
        count: recommendations ? spaces.length : suggested.length,
      })}
      subtitle={t('spacesSubtitle')}
      seeAllHref={`/${lang}/network`}
    >
      {recommendations ? (
        <div className={grid}>
          {spaces.map((space) => (
            <SuggestedSpaceCard key={space.id} space={space} lang={lang} />
          ))}
        </div>
      ) : error ? (
        <HomeSectionError
          section={t('sectionRecommendations')}
          onRetry={retry}
        />
      ) : (
        <div
          className={grid}
          data-testid="home-suggested-spaces-loading"
          aria-busy="true"
        >
          {suggested.map((slug) => (
            <div
              key={slug}
              className="animate-pulse border border-border bg-muted"
              style={{ height: CARD_HEIGHT }}
              aria-hidden
            />
          ))}
        </div>
      )}
    </HomeWidget>
  );
}
