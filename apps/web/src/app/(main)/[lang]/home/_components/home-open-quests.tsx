'use client';

import { useTranslations } from 'next-intl';
import { useAuthentication } from '@hypha-platform/authentication';
import { spaceQuestDetailHref } from '@hypha-platform/core/client';
import type { MemberHomeRecommendedQuest } from '@hypha-platform/core/member-home-feed';
import type { Locale } from '@hypha-platform/i18n';
import { UserSpaceState } from '@hypha-platform/epics/user-space-state';
import dynamic from 'next/dynamic';

import {
  HOME_CONTENT,
  HomeOutlineLink,
  HomeSectionError,
  HomeSeeAllHeader,
  HomeSpaceLine,
} from './home-ui';
import { useHomeRecommendations } from './use-home-feed';

const SpaceAccessDenied = dynamic(
  () =>
    import('@hypha-platform/epics/space-access-denied').then(
      (mod) => mod.SpaceAccessDenied,
    ),
  { ssr: false },
);

const OPEN_QUESTS_LIMIT = 24;

function RecommendedQuestCard({
  quest,
  lang,
}: {
  quest: MemberHomeRecommendedQuest;
  lang: Locale;
}) {
  const t = useTranslations('HomeFeed');
  return (
    <article className="flex min-w-0 flex-col gap-2 border border-border bg-card p-3">
      <h3 className="text-[15px] font-medium text-foreground">{quest.name}</h3>
      <HomeSpaceLine
        logo={quest.spaceLogo}
        title={quest.spaceTitle}
        size={16}
      />
      {quest.rewards.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {quest.rewards.map((reward, index) => (
            <li
              key={`${reward.symbol}-${index}`}
              className="border border-border px-1.5 py-0.5 text-[10px] font-medium text-foreground"
            >
              {reward.symbol} {reward.amount}
            </li>
          ))}
        </ul>
      ) : null}
      {quest.goal ? (
        <p className="line-clamp-2 text-[12px] text-muted-foreground">
          {quest.goal}
        </p>
      ) : null}
      <p className="text-[11px] text-muted-foreground">
        {t('milestoneCount', { count: quest.milestoneCount })}
      </p>
      <div className="mt-auto pt-1">
        <HomeOutlineLink
          href={spaceQuestDetailHref(lang, quest.spaceSlug, quest.slug)}
          target="_blank"
        >
          {t('viewQuest')}
        </HomeOutlineLink>
      </div>
    </article>
  );
}

/** Open quests in spaces outside the viewer's own, most recently updated first. */
export function HomeOpenQuestsPage({ lang }: { lang: Locale }) {
  const t = useTranslations('HomeFeed');
  const { isAuthenticated, isLoading: authLoading } = useAuthentication();
  const { recommendations, error, isLoading, retry } = useHomeRecommendations({
    enabled: isAuthenticated,
    spaces: 0,
    quests: OPEN_QUESTS_LIMIT,
    includeMemberSpaces: true,
  });
  const quests = recommendations?.quests ?? [];
  if (!authLoading && !isAuthenticated) {
    return (
      <div className="px-4 py-8 sm:px-6 lg:px-10">
        <SpaceAccessDenied userState={UserSpaceState.NOT_LOGGED_IN} />
      </div>
    );
  }
  return (
    <div className="px-4 pb-12 pt-6 sm:px-6 md:pt-8 lg:px-10">
      <div className={`${HOME_CONTENT} flex flex-col gap-8`}>
        <HomeSeeAllHeader
          lang={lang}
          title={t('openQuestsTitle', { count: quests.length })}
          subtitle={t('openQuestsSubtitle')}
        />
        {isLoading ? (
          <div className="grid gap-4 md:grid-cols-3" aria-busy="true">
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="h-[168px] animate-pulse border border-border bg-muted"
              />
            ))}
          </div>
        ) : error ? (
          <HomeSectionError
            section={t('sectionRecommendations')}
            onRetry={retry}
          />
        ) : quests.length === 0 ? (
          <p className="border border-border bg-card px-5 py-7 text-center text-[13px] text-muted-foreground">
            {t('recommendationsEmpty')}
          </p>
        ) : (
          <div className="grid min-w-0 gap-4 md:grid-cols-3">
            {quests.map((quest) => (
              <RecommendedQuestCard key={quest.id} quest={quest} lang={lang} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
