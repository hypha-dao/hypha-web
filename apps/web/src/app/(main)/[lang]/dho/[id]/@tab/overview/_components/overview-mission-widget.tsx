'use client';

import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  FileCheck2,
  Radio,
  Scroll,
  UsersRound,
} from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import {
  officialSectionMarkdown,
  useFindCoherences,
  useSpaceBySlug,
} from '@hypha-platform/core/client';
import {
  useSpaceContext,
  useSpaceDocumentsWithStatuses,
  useSpaceQuests,
} from '@hypha-platform/epics';
import { Button } from '@hypha-platform/ui';
import { useMembers } from '@web/hooks/use-members';

import { firstTwoMarkdownParagraphs, stampOf } from './overview-ops-helpers';
import {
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
  const { overview: questsOverview, isLoading: questsLoading } =
    useSpaceQuests(spaceSlug);
  const { coherences, isLoading: signalsLoading } = useFindCoherences({
    spaceSlug,
  });
  const { documents, isLoading: documentsLoading } =
    useSpaceDocumentsWithStatuses({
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
  const questsTotal = questsActive + questsCompleted;
  const openSignals = (coherences ?? []).filter((signal) => !signal.archived);
  const weekCutoff = Date.now() - WEEK_MS;
  const signalsNewWeek = openSignals.filter(
    (signal) => stampOf(signal.createdAt) >= weekCutoff,
  ).length;
  const passedCount = documents.accepted.length;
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
      ? 'grid grid-cols-2 gap-3'
      : 'grid grid-cols-2 gap-3 lg:grid-cols-4';

  const stats = [
    {
      key: 'members',
      href: `${home}/members`,
      icon: UsersRound,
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
      icon: Scroll,
      label: t('missionStatQuests'),
      value: questsTotal,
      sub: t('missionQuestsSub', {
        active: questsActive,
        completed: questsCompleted,
      }),
    },
    {
      key: 'signals',
      href: `${home}/coherence`,
      icon: Radio,
      label: t('missionStatSignals'),
      value: openSignals.length,
      sub: t('missionSignalsSub', { count: signalsNewWeek }),
    },
    {
      key: 'agreements',
      href: `${home}/agreements`,
      icon: FileCheck2,
      label: t('missionStatAgreements'),
      value: passedCount,
      sub: t('missionAgreementsSub', { count: proposalsTotal }),
    },
  ] as const;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <OverviewWidgetShell className="flex flex-col gap-[18px]">
        <div className="flex min-w-0 items-center gap-2">
          <BookOpen
            className="size-3.5 shrink-0 text-neutral-11"
            strokeWidth={1.5}
            aria-hidden
          />
          <h2 className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-11">
            {title ?? t('missionLabel')}
          </h2>
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 px-3"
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
          <div className="flex min-w-0 flex-col gap-3">
            <p
              className="line-clamp-2 text-[20px] font-medium leading-[30px] text-foreground"
              style={{ fontFamily: 'var(--font-family-heading)' }}
            >
              {heading}
            </p>
            {body ? (
              <p className="line-clamp-2 text-[14px] leading-[22px] text-neutral-11">
                {body}
              </p>
            ) : null}
          </div>
        ) : null}
      </OverviewWidgetShell>
      <div className={statsGrid}>
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Link
              key={stat.key}
              href={stat.href}
              className="group flex min-w-0 flex-col gap-2 border border-border bg-background p-3 hover:bg-foreground/[0.02]"
            >
              <div className="flex items-center gap-2">
                <span className="grid size-8 shrink-0 place-items-center border border-border text-neutral-11">
                  <Icon className="size-3.5" strokeWidth={1.5} aria-hidden />
                </span>
                <span className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-11">
                  {stat.label}
                </span>
                <ArrowUpRight
                  className="size-3.5 shrink-0 text-neutral-11 group-hover:text-foreground"
                  strokeWidth={1.5}
                  aria-hidden
                />
              </div>
              <p
                className="text-[1.75rem] font-medium leading-none tabular-nums text-foreground"
                style={{ fontFamily: 'var(--font-family-heading)' }}
              >
                {loading ? (
                  <span className="inline-block h-8 w-12 bg-muted" />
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
