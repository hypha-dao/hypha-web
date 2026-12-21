'use client';

import { Flag, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type {
  MemberHomeRecommendations,
  MemberHomeRecommendedSpace,
} from '@hypha-platform/core/member-home-feed';
import { getDhoPathOverview } from '@hypha-platform/epics';
import { isSafeImageUrl } from '@hypha-platform/epics/safe-image-url';
import type { Locale } from '@hypha-platform/i18n';

import {
  HOME_HEADING_FONT,
  HomeComingSoon,
  HomeEmptyCard,
  HomeOutlineLink,
  HomeSectionError,
  HomeSectionHeader,
  HomeSpaceLogo,
} from './home-ui';
import { useHomeRecommendations } from './use-home-feed';

export const SPACES_FOR_YOU_ID = 'spaces-for-you';
export const QUESTS_FOR_YOU_ID = 'quests-for-you';

function GettingStarted({
  lang,
  personSlug,
}: {
  lang: Locale;
  personSlug: string;
}) {
  const t = useTranslations('HomeFeed');
  const steps: Array<{
    key: string;
    title: string;
    body: string;
    action: string;
    /** No link while the feature is not built: the step shows Coming soon. */
    href: string | null;
  }> = [
    {
      key: 'profile',
      title: t('stepProfileTitle'),
      body: t('stepProfileBody'),
      action: t('stepProfileAction'),
      href: `/${lang}/profile/${personSlug}/edit`,
    },
    {
      key: 'space',
      title: t('stepSpaceTitle'),
      body: t('stepSpaceBody'),
      action: t('stepSpaceAction'),
      href: `/${lang}/network`,
    },
    {
      key: 'quests',
      title: t('stepQuestsTitle'),
      body: t('stepQuestsBody'),
      action: t('comingSoon'),
      href: null,
    },
  ];
  return (
    <section aria-label={t('gettingStarted')}>
      <ol className="grid min-w-0 gap-4 md:grid-cols-3">
        {steps.map((step, index) => (
          <li
            key={step.key}
            className="flex min-w-0 flex-col gap-2 border border-border bg-card p-4"
            data-testid="home-getting-started-step"
          >
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {String(index + 1).padStart(2, '0')}
            </span>
            <h3 className="text-[15px] font-medium text-foreground">
              {step.title}
            </h3>
            <p className="text-[12px] text-muted-foreground">{step.body}</p>
            <div className="mt-auto pt-2">
              {step.href ? (
                <HomeOutlineLink href={step.href}>
                  {step.action}
                </HomeOutlineLink>
              ) : (
                <HomeComingSoon>{step.action}</HomeComingSoon>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function RecommendedSpaceCard({
  space,
  lang,
}: {
  space: MemberHomeRecommendedSpace;
  lang: Locale;
}) {
  const t = useTranslations('HomeFeed');
  return (
    <article className="flex min-w-0 flex-col border border-border bg-card">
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
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Users className="size-3" strokeWidth={1.5} aria-hidden />
            {t('memberCount', { count: space.memberCount })}
          </span>
          <span className="inline-flex items-center gap-1">
            <Flag className="size-3" strokeWidth={1.5} aria-hidden />
            {t('openQuestCount', { count: space.openQuestCount })}
          </span>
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

function CardsSkeleton({ height }: { height: number }) {
  return (
    <div className="grid gap-4 md:grid-cols-3" aria-hidden>
      {[0, 1, 2].map((index) => (
        <div
          key={index}
          className="animate-pulse border border-border bg-muted"
          style={{ height }}
        />
      ))}
    </div>
  );
}

/**
 * Frame 03: a signed-in person in no space. Getting started, then spaces they
 * could join, and Quests for you as Coming soon until quest discovery exists.
 * No Your spaces, calls, proposals, signals or quests.
 */
export function HomeNewUser({
  lang,
  personSlug,
}: {
  lang: Locale;
  personSlug: string;
}) {
  const state = useHomeRecommendations({ enabled: true, quests: 0 });
  return <HomeNewUserView lang={lang} personSlug={personSlug} {...state} />;
}

export function HomeNewUserView({
  lang,
  personSlug,
  recommendations,
  error,
  isLoading,
  retry,
}: {
  lang: Locale;
  personSlug: string;
  recommendations: MemberHomeRecommendations | undefined;
  error: unknown;
  isLoading: boolean;
  retry: () => void;
}) {
  const t = useTranslations('HomeFeed');
  const spaces = recommendations?.spaces ?? [];
  return (
    <div className="flex min-w-0 flex-col gap-10">
      <GettingStarted lang={lang} personSlug={personSlug} />
      <section
        className="flex min-w-0 flex-col gap-3"
        aria-labelledby={SPACES_FOR_YOU_ID}
      >
        <HomeSectionHeader
          id={SPACES_FOR_YOU_ID}
          title={t('spacesForYou', { count: spaces.length })}
          seeAllHref={`/${lang}/network`}
        />
        {isLoading ? (
          <CardsSkeleton height={292} />
        ) : error ? (
          <HomeSectionError
            section={t('sectionRecommendations')}
            onRetry={retry}
          />
        ) : spaces.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {t('recommendationsEmpty')}
          </p>
        ) : (
          <div className="grid min-w-0 gap-4 md:grid-cols-3">
            {spaces.map((space) => (
              <RecommendedSpaceCard key={space.id} space={space} lang={lang} />
            ))}
          </div>
        )}
      </section>
      <section
        className="flex min-w-0 flex-col gap-3"
        aria-labelledby={QUESTS_FOR_YOU_ID}
      >
        <HomeSectionHeader id={QUESTS_FOR_YOU_ID} title={t('questsForYou')} />
        <HomeEmptyCard
          title={t('questsComingSoonTitle')}
          body={t('questsComingSoonBody')}
          action={<HomeComingSoon>{t('comingSoon')}</HomeComingSoon>}
        />
      </section>
    </div>
  );
}
