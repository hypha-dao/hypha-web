'use client';

import { useTranslations } from 'next-intl';
import { useAuthentication } from '@hypha-platform/authentication';
import type { Locale } from '@hypha-platform/i18n';
import { UserSpaceState } from '@hypha-platform/epics/user-space-state';
import dynamic from 'next/dynamic';

import { RecommendedQuestCard } from './home-new-user';
import { HOME_CONTENT, HomeSectionError, HomeSeeAllHeader } from './home-ui';
import { useHomeRecommendations } from './use-home-feed';

const SpaceAccessDenied = dynamic(
  () =>
    import('@hypha-platform/epics/space-access-denied').then(
      (mod) => mod.SpaceAccessDenied,
    ),
  { ssr: false },
);

const OPEN_QUESTS_LIMIT = 24;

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
