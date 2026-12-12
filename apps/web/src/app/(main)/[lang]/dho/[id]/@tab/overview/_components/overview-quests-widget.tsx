'use client';

import Link from 'next/link';
import { ArrowRight, Flag } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import {
  questHealthDisplay,
  stripMarkdownToPlain,
  useMe,
  type QuestRecord,
} from '@hypha-platform/core/client';
import {
  PersonAvatar,
  SPACE_SECTION_NAV_ICONS,
  useSpaceQuests,
} from '@hypha-platform/epics';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useMembers } from '@web/hooks/use-members';

import {
  formatQuestTargetShort,
  questMilestoneProgress,
  selectActiveQuests,
} from './overview-ops-helpers';
import {
  OVERVIEW_SECTION_TITLE,
  OverviewEmptyState,
  OverviewQuiet,
  OverviewRowsSkeleton,
  OverviewSeeMoreButton,
} from './overview-ops-chrome';

type OverviewQuestsWidgetProps = {
  spaceSlug: string;
  home: string;
  title?: string;
  placement?: 'main' | 'rail';
};

function healthTone(state: string | null): { dot: string; text: string } {
  if (state === 'at_risk') {
    return { dot: 'bg-warning-9', text: 'text-warning-11' };
  }
  if (state === 'off_track') {
    return { dot: 'bg-error-9', text: 'text-error-11' };
  }
  return { dot: 'bg-success-9', text: 'text-success-11' };
}

function QuestOverviewCard({
  quest,
  href,
  locale,
}: {
  quest: QuestRecord;
  href: string;
  locale: string;
}) {
  const t = useTranslations('OverviewOps');
  const health = questHealthDisplay(quest);
  const tone = healthTone(health.state);
  const progress = questMilestoneProgress(quest);
  const target = formatQuestTargetShort(quest.targetDate, locale);
  const leadName = quest.leadName.trim();
  const memberCount = quest.members.length;
  const goal = stripMarkdownToPlain(quest.goal);

  return (
    <article className="flex min-w-0 flex-col gap-4 border border-border bg-background p-5 sm:p-6">
      <div className="flex min-w-0 items-center gap-2">
        <span
          className="inline-flex shrink-0 items-center gap-1.5 px-1.5 py-0.5 text-[12px] font-medium"
          style={{
            color: '#1f7a4c',
            backgroundColor: 'color-mix(in srgb, #1f7a4c 12%, transparent)',
          }}
        >
          <span className="size-1.5 rounded-full bg-current" aria-hidden />
          {t('questsActive')}
        </span>
        <span className={cn('text-1 font-medium', tone.text)}>
          {health.label}
        </span>
        {target ? (
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-1 text-neutral-11">
            <Flag className="size-3" strokeWidth={1.5} aria-hidden />
            {t('questsTarget', { date: target })}
          </span>
        ) : null}
      </div>
      <h3
        className="text-[17px] font-medium leading-snug text-foreground"
        style={{ fontFamily: 'var(--font-family-heading)' }}
      >
        {quest.name}
      </h3>
      {goal ? (
        <p className="line-clamp-1 text-[13px] leading-snug text-neutral-11">
          {goal}
        </p>
      ) : null}
      <div className="flex min-w-0 items-center gap-2">
        {leadName ? (
          <PersonAvatar
            size="sm"
            shape="square"
            showPresence={false}
            avatarSrc={quest.leadAvatarUrl ?? undefined}
            userName={leadName}
            personId={quest.leadPersonId ?? undefined}
            className="!h-5 !w-5"
          />
        ) : null}
        <p className="min-w-0 truncate text-[13px] text-foreground">
          {leadName ? t('questsLead', { name: leadName }) : null}
          {memberCount > 0 ? t('questsMembers', { count: memberCount }) : null}
        </p>
      </div>
      {progress.total > 0 ? (
        <div className="flex items-center gap-2">
          <div className="h-1 flex-1 overflow-hidden bg-foreground/10">
            <div
              className="h-full bg-foreground/70"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
          <span className="shrink-0 text-1 tabular-nums text-neutral-11">
            {t('questsMilestone', {
              current: progress.current,
              total: progress.total,
            })}
          </span>
        </div>
      ) : null}
      <div className="mt-auto flex min-w-0 items-center gap-2 border-t border-border pt-4">
        <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-11">
          {t('questsReward')}
        </span>
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {quest.rewards.map((reward, index) => (
            <span
              key={`${reward.token}-${index}`}
              className="border border-border px-2 py-0.5 text-[12px] tabular-nums text-foreground"
            >
              {reward.amount} {reward.token}
            </span>
          ))}
        </div>
        <Link
          href={href}
          className="inline-flex shrink-0 items-center gap-1 text-1 text-neutral-11 hover:text-foreground"
        >
          {t('questsOpen')}
          <ArrowRight className="size-3.5" strokeWidth={1.5} aria-hidden />
        </Link>
      </div>
    </article>
  );
}

export function OverviewQuestsWidget({
  spaceSlug,
  home,
  title,
  placement = 'main',
}: OverviewQuestsWidgetProps) {
  const t = useTranslations('OverviewOps');
  const locale = useLocale();
  const { person } = useMe();
  const { overview, isLoading, error } = useSpaceQuests(spaceSlug);
  const { persons, isLoading: membersLoading } = useMembers({
    spaceSlug,
    paginationDisabled: true,
  });
  const isMember =
    !membersLoading &&
    person?.id != null &&
    (persons.data ?? []).some((member) => member.id === person.id);
  const quests = selectActiveQuests(overview?.quests ?? [], 2);
  const createHref = `${home}/quests/new?fresh=1`;

  return (
    <section className="flex min-w-0 flex-col gap-5">
      <div className="flex w-full min-w-0 items-center justify-between gap-2">
        <h2 className={OVERVIEW_SECTION_TITLE}>{title ?? t('questsTitle')}</h2>
        <OverviewSeeMoreButton
          href={`${home}/quests`}
          label={t('questsSeeMore')}
        />
      </div>
      {isLoading ? (
        <OverviewRowsSkeleton rows={4} />
      ) : error ? (
        <OverviewQuiet>{t('questsError')}</OverviewQuiet>
      ) : quests.length === 0 ? (
        <OverviewEmptyState
          layout={placement === 'rail' ? 'stack' : 'split'}
          icon={SPACE_SECTION_NAV_ICONS.quests}
          title={t('questsEmpty')}
          description={t('questsEmptyBody')}
          action={
            isMember ? (
              <Button asChild size="sm" className="h-7 min-h-7 px-2.5">
                <Link href={createHref}>{t('questsCreate')}</Link>
              </Button>
            ) : (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-7 min-h-7 px-2.5"
              >
                <Link href={`${home}/quests`}>{t('questsSeeMore')}</Link>
              </Button>
            )
          }
        />
      ) : (
        <div
          className={cn(
            'flex min-w-0 gap-4',
            placement === 'rail'
              ? 'flex-col'
              : 'flex-col md:flex-row md:flex-wrap',
          )}
        >
          {quests.map((quest) => (
            <div
              key={quest.slug}
              className={cn(
                'min-w-0',
                placement === 'rail'
                  ? 'w-full'
                  : 'w-full md:w-[calc(50%-0.5rem)]',
              )}
            >
              <QuestOverviewCard
                quest={quest}
                href={`${home}/quests/${encodeURIComponent(quest.slug)}`}
                locale={locale}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
