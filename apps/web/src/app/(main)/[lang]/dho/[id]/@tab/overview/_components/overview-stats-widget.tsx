'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useFindCoherences, useSpaceBySlug } from '@hypha-platform/core/client';
import {
  SPACE_SECTION_NAV_ICONS,
  useSpaceDocumentsWithStatuses,
  useSpaceQuests,
} from '@hypha-platform/epics';
import { useMembers } from '@web/hooks/use-members';

import { useOverviewOpeningHold } from './overview-opening-hold';
import { missionStatAmount } from './overview-ops-helpers';
import { OverviewMissionStatCard } from './overview-ops-chrome';

type OverviewStatsWidgetProps = {
  spaceSlug: string;
  home: string;
  placement?: 'main' | 'rail';
};

export function OverviewStatsWidget({
  spaceSlug,
  home,
  placement = 'main',
}: OverviewStatsWidgetProps) {
  const t = useTranslations('OverviewOps');
  const format = useFormatter();
  const { space } = useSpaceBySlug(spaceSlug);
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

  const peopleCount = persons.data?.length ?? 0;
  const memberSpaceCount = memberSpaces.data?.length ?? 0;
  const membersCount = peopleCount + memberSpaceCount;
  const membersTotal = missionStatAmount(
    membersError,
    persons.data !== undefined,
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
    membersLoading || questsLoading || signalsLoading || documentsLoading;
  useOverviewOpeningHold('overview-stats', loading);
  const statsGrid =
    placement === 'rail'
      ? 'grid grid-cols-2 gap-3 sm:gap-4'
      : 'grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4';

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
    <div className={statsGrid}>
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
  );
}
