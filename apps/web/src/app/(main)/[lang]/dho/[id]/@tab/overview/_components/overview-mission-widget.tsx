'use client';

import Link from 'next/link';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import {
  officialSectionMarkdown,
  stripMarkdownToPlain,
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
  stampOf,
} from './overview-ops-helpers';
import {
  OVERVIEW_CARD_TITLE,
  OVERVIEW_HEADER_ICON,
  OverviewEmptyState,
  OverviewQuiet,
  OverviewRowsSkeleton,
  OverviewWidgetShell,
} from './overview-ops-chrome';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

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
  } = useMembers({ spaceSlug, paginationDisabled: true });
  const {
    overview: questsOverview,
    isLoading: questsLoading,
    error: questsError,
  } = useSpaceQuests(spaceSlug);
  const { coherences, isLoading: signalsLoading } = useFindCoherences({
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
  const membersTotal = peopleCount + memberSpaceCount;
  const questsActive = questsOverview?.counts.active ?? 0;
  const questsCompleted = questsOverview?.counts.completed ?? 0;
  const questsTotal = missionStatAmount(
    questsError,
    questsOverview != null,
    questsActive + questsCompleted,
  );
  const openSignals = (coherences ?? []).filter((signal) => !signal.archived);
  const weekCutoff = Date.now() - WEEK_MS;
  const signalsNewWeek = openSignals.filter(
    (signal) => stampOf(signal.createdAt) >= weekCutoff,
  ).length;
  const passedCount = missionStatAmount(
    documentsError,
    documentsError == null,
    documents.accepted.length,
  );
  const proposalsTotal =
    documents.accepted.length +
    documents.rejected.length +
    documents.onVoting.length;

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
      sub: t('missionMembersSub', {
        people: peopleCount,
        spaces: memberSpaceCount,
      }),
    },
    {
      key: 'quests',
      href: `${home}/quests`,
      icon: SPACE_SECTION_NAV_ICONS.quests,
      label: t('missionStatQuests'),
      value: questsTotal,
      sub:
        questsTotal == null
          ? ''
          : t('missionQuestsSub', {
              active: questsActive,
              completed: questsCompleted,
            }),
    },
    {
      key: 'signals',
      href: `${home}/coherence`,
      icon: SPACE_SECTION_NAV_ICONS.coherence,
      label: t('missionStatSignals'),
      value: openSignals.length,
      sub: t('missionSignalsSub', { count: signalsNewWeek }),
    },
    {
      key: 'agreements',
      href: `${home}/agreements`,
      icon: SPACE_SECTION_NAV_ICONS.agreements,
      label: t('missionStatAgreements'),
      value: passedCount,
      sub:
        passedCount == null
          ? ''
          : t('missionAgreementsSub', { count: proposalsTotal }),
    },
  ] as const;

  return (
    <div className="flex min-w-0 flex-col gap-6">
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
          <div className="flex min-w-0 flex-col gap-4">
            <p
              className="line-clamp-2 text-[20px] font-medium leading-[30px] text-foreground"
              style={{ fontFamily: 'var(--font-family-heading)' }}
            >
              {stripMarkdownToPlain(heading)}
            </p>
            {body ? (
              <p className="line-clamp-2 text-[14px] leading-[22px] text-neutral-11">
                {stripMarkdownToPlain(body)}
              </p>
            ) : null}
          </div>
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
      <div className={statsGrid}>
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Link
              key={stat.key}
              href={stat.href}
              className="group flex min-w-0 flex-col gap-4 border border-border bg-background p-4 hover:bg-foreground/[0.02] sm:gap-5 sm:p-5"
            >
              <div className="flex min-w-0 items-center justify-between gap-1.5">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Icon
                    className="size-3.5 shrink-0 text-neutral-11"
                    strokeWidth={1.5}
                    aria-hidden
                  />
                  <span className="text-[11px] font-semibold uppercase leading-none tracking-[0.06em] text-neutral-11">
                    {stat.label}
                  </span>
                </span>
                <ArrowUpRight
                  className="size-3 shrink-0 text-neutral-11 group-hover:text-foreground"
                  strokeWidth={1.5}
                  aria-hidden
                />
              </div>
              <p
                className="text-[1.5rem] font-medium leading-none tabular-nums text-foreground sm:text-[1.75rem]"
                style={{ fontFamily: 'var(--font-family-heading)' }}
              >
                {loading ? (
                  <span className="inline-block h-8 w-12 bg-muted" />
                ) : stat.value == null ? (
                  '—'
                ) : (
                  format.number(stat.value)
                )}
              </p>
              <p className="text-1 text-neutral-11">{stat.sub}</p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
