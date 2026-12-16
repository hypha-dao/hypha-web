'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import {
  officialSectionMarkdown,
  useFindCoherences,
  useSpaceBySlug,
} from '@hypha-platform/core/client';
import {
  SPACE_SECTION_NAV_ICONS,
  useSpaceContext,
  useSpaceDocumentsWithStatuses,
  useSpaceQuests,
} from '@hypha-platform/epics';
import { Button } from '@hypha-platform/ui';
import { useMembers } from '@web/hooks/use-members';

import {
  firstTwoMarkdownParagraphs,
  missionStatAmount,
} from './overview-ops-helpers';
import {
  OVERVIEW_CARD_TITLE,
  OVERVIEW_HEADER_ICON,
  OverviewEmptyState,
  OverviewMissionCopy,
  OverviewMissionStatCard,
  OverviewQuiet,
  OverviewRowsSkeleton,
  OverviewWidgetShell,
} from './overview-ops-chrome';
import {
  OVERVIEW_MISSION_STATS_EXTRA_CLASS,
  OVERVIEW_MISSION_TO_STATS_GAP_CLASS,
} from './overview-spacing';

type OverviewMissionWidgetProps = {
  spaceSlug: string;
  home: string;
  title?: string;
  placement?: 'main' | 'rail';
};

export function OverviewMissionWidget({
  spaceSlug,
  home,
  title,
  placement = 'main',
}: OverviewMissionWidgetProps) {
  const t = useTranslations('OverviewOps');
  const format = useFormatter();
  const { space } = useSpaceBySlug(spaceSlug);
  const {
    overview,
    isLoading: contextLoading,
    error: contextError,
  } = useSpaceContext(spaceSlug);
  const {
    persons,
    spaces: memberSpaces,
    isLoading: membersLoading,
    error: membersError,
  } = useMembers({ spaceSlug, paginationDisabled: true });
  const {
    overview: questsOverview,
    isLoading: questsLoading,
    error: questsError,
  } = useSpaceQuests(spaceSlug);
  const {
    coherences,
    isLoading: signalsLoading,
    error: signalsError,
  } = useFindCoherences({
    spaceSlug,
  });
  const {
    documents,
    isLoading: documentsLoading,
    error: documentsError,
  } = useSpaceDocumentsWithStatuses({
    spaceSlug,
    spaceId: space?.web3SpaceId,
  });

  const missionSection = overview?.sections.find(
    (section) => section.sectionKey === 'mission',
  );
  const missionText = missionSection
    ? officialSectionMarkdown(missionSection)?.trim() ?? ''
    : '';
  const { heading, body } = firstTwoMarkdownParagraphs(missionText);

  const peopleCount = persons.data?.length ?? 0;
  const memberSpaceCount = memberSpaces.data?.length ?? 0;
  const membersCount = peopleCount + memberSpaceCount;
  const membersTotal = missionStatAmount(
    membersError,
    membersError == null || membersCount > 0,
    membersCount,
  );
  const questsActive = questsOverview?.counts.active ?? 0;
  const questsCompleted = questsOverview?.counts.completed ?? 0;
  const questsTotal = missionStatAmount(
    questsError,
    questsOverview != null,
    questsActive + questsCompleted,
  );
  const openSignals = (coherences ?? []).filter((signal) => !signal.archived);
  const signalsTotal = missionStatAmount(
    signalsError,
    coherences != null,
    openSignals.length,
  );
  const passedCount = missionStatAmount(
    documentsError,
    documentsError == null,
    documents.accepted.length,
  );

  const loading =
    contextLoading ||
    membersLoading ||
    questsLoading ||
    signalsLoading ||
    documentsLoading;
  const statsGrid =
    placement === 'rail'
      ? 'grid grid-cols-2 gap-3 sm:gap-4'
      : 'grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4';
  const MissionIcon = SPACE_SECTION_NAV_ICONS.context;

  const stats = [
    {
      key: 'members',
      href: `${home}/members`,
      icon: SPACE_SECTION_NAV_ICONS.members,
      label: t('missionStatMembers'),
      value: membersTotal,
    },
    {
      key: 'quests',
      href: `${home}/quests`,
      icon: SPACE_SECTION_NAV_ICONS.quests,
      label: t('missionStatQuests'),
      value: questsTotal,
    },
    {
      key: 'signals',
      href: `${home}/coherence`,
      icon: SPACE_SECTION_NAV_ICONS.coherence,
      label: t('missionStatSignals'),
      value: signalsTotal,
    },
    {
      key: 'agreements',
      href: `${home}/agreements`,
      icon: SPACE_SECTION_NAV_ICONS.agreements,
      label: t('missionStatAgreements'),
      value: passedCount,
    },
  ] as const;

  return (
    <div
      className={`flex min-w-0 flex-col ${OVERVIEW_MISSION_TO_STATS_GAP_CLASS}`}
    >
      <OverviewWidgetShell className="flex flex-col gap-4 sm:gap-5">
        <div className="flex min-w-0 items-center gap-2">
          <MissionIcon
            className={OVERVIEW_HEADER_ICON}
            strokeWidth={1.5}
            aria-hidden
          />
          <h2 className={`${OVERVIEW_CARD_TITLE} flex-1`}>
            {title ?? t('missionLabel')}
          </h2>
          <Button
            asChild
            variant="outline"
            size="sm"
            className="h-7 min-h-7 shrink-0 whitespace-nowrap px-2.5"
          >
            <Link href={`${home}/compass`}>
              {t('missionCheckCompass')}
              <ArrowRight className="size-3.5" strokeWidth={1.5} aria-hidden />
            </Link>
          </Button>
        </div>
        {loading && !heading ? (
          <OverviewRowsSkeleton rows={2} />
        ) : contextError && !heading ? (
          <OverviewQuiet>{t('missionError')}</OverviewQuiet>
        ) : heading ? (
          <OverviewMissionCopy heading={heading} body={body} />
        ) : (
          <OverviewEmptyState
            framed={false}
            layout={placement === 'rail' ? 'stack' : 'split'}
            showIcon={false}
            title={t('missionEmptyTitle')}
            description={t('missionEmptyBody')}
            action={
              <Button asChild size="sm" className="h-7 min-h-7 px-2.5">
                <Link href={`${home}/compass`}>{t('missionEmptyCta')}</Link>
              </Button>
            }
          />
        )}
      </OverviewWidgetShell>
      <div className={`${OVERVIEW_MISSION_STATS_EXTRA_CLASS} ${statsGrid}`}>
        {stats.map((stat) => (
          <OverviewMissionStatCard
            key={stat.key}
            href={stat.href}
            icon={stat.icon}
            label={stat.label}
            amount={
              loading ? (
                <span className="inline-block h-8 w-12 bg-muted" />
              ) : stat.value == null ? (
                '—'
              ) : (
                format.number(stat.value)
              )
            }
          />
        ))}
      </div>
    </div>
  );
}
