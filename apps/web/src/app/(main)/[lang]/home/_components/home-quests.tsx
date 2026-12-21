'use client';

import Link from 'next/link';
import { Calendar } from 'lucide-react';
import { useFormatter, useLocale, useNow, useTranslations } from 'next-intl';
import {
  memberHomeQuestDate,
  memberHomeQuestGroup,
  memberHomeQuestProgress,
  type MemberHomeQuest,
} from '@hypha-platform/core/member-home-feed';
import { spaceQuestDetailHref } from '@hypha-platform/core/client';
import { formatQuestTargetShort } from '@hypha-platform/core/space/overview-ops';
import type { Locale } from '@hypha-platform/i18n';
import { cn } from '@hypha-platform/ui-utils';

import {
  HOME_ACTION_TEXT,
  HomeOutlineLink,
  HomeRowsSkeleton,
  HomeScrollList,
  HomeSectionError,
  HomeSectionHeader,
  HomeSpaceLine,
  HomeTag,
} from './home-ui';

export const MY_QUESTS_ID = 'my-quests';

function useQuestDateLabel() {
  const t = useTranslations('HomeFeed');
  const locale = useLocale();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  return (quest: MemberHomeQuest): string | null => {
    const date = memberHomeQuestDate(quest);
    if (!date) return null;
    if (date.kind === 'due' || date.kind === 'target') {
      const short = formatQuestTargetShort(date.date, locale);
      if (!short) return null;
      return date.kind === 'due'
        ? t('questDue', { date: short })
        : t('questTarget', { date: short });
    }
    const at = new Date(date.at);
    if (Number.isNaN(at.getTime())) return null;
    if (date.kind === 'proposed') {
      return t('questProposed', {
        time: format.relativeTime(at, { now, style: 'narrow' }),
      });
    }
    return t('questCompleted', {
      date: format.dateTime(at, { day: 'numeric', month: 'short' }),
    });
  };
}

/**
 * Title, space, role (or status on SEE ALL), one calendar date and the
 * milestone bar. The row and its CTA open the quest in a new tab.
 */
export function HomeQuestRow({
  quest,
  lang,
}: {
  quest: MemberHomeQuest;
  lang: Locale;
}) {
  const t = useTranslations('HomeFeed');
  const dateLabel = useQuestDateLabel()(quest);
  const progress = memberHomeQuestProgress(quest);
  const group = memberHomeQuestGroup(quest.status);
  const href = spaceQuestDetailHref(lang, quest.spaceSlug, quest.slug);
  const tag =
    group === 'proposed'
      ? t('statusProposed')
      : group === 'completed'
      ? t('statusCompleted')
      : quest.role === 'lead'
      ? t('roleLead')
      : t('roleMember');
  return (
    <div
      className="relative flex min-w-0 items-center gap-6 border-b border-border bg-card px-5 py-4 transition-colors last:border-b-0 hover:bg-secondary/60"
      data-testid="home-quest-row"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="min-w-0 truncate text-[15px] font-medium text-foreground">
          {quest.name}
        </p>
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <HomeSpaceLine
            logo={quest.spaceLogo}
            title={quest.spaceTitle}
            size={16}
            className="gap-1.5"
          />
          <HomeTag>{tag}</HomeTag>
          {dateLabel ? (
            <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground">
              <Calendar className="size-3" strokeWidth={1.5} aria-hidden />
              {dateLabel}
            </span>
          ) : null}
        </div>
        {progress.total > 0 || progress.notStarted ? (
          <div className="flex w-full max-w-[280px] flex-col gap-1.5">
            <span className="text-[12px] text-muted-foreground">
              {progress.notStarted
                ? t('notStarted')
                : t('milestoneProgress', {
                    current: progress.current,
                    total: progress.total,
                  })}
            </span>
            <span
              className="block h-1 w-full overflow-hidden bg-secondary"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress.percent}
            >
              <span
                className="block h-full bg-primary"
                style={{ width: `${progress.percent}%` }}
              />
            </span>
          </div>
        ) : null}
      </div>
      <Link
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(
          HOME_ACTION_TEXT,
          'shrink-0 text-foreground after:absolute after:inset-0 after:content-[""] hover:underline',
        )}
      >
        {group === 'active' ? t('openQuest') : t('viewQuest')}
        <span className="sr-only">: {quest.name}</span>
      </Link>
    </div>
  );
}

export function HomeQuestList({
  quests,
  lang,
}: {
  quests: MemberHomeQuest[];
  lang: Locale;
}) {
  return (
    <div className="flex min-w-0 flex-col border border-border">
      {quests.map((quest) => (
        <HomeQuestRow key={quest.id} quest={quest} lang={lang} />
      ))}
    </div>
  );
}

/** Active quests the viewer leads or is a member of. */
export function HomeQuestsSection({
  lang,
  quests,
  loading,
  failed,
  onRetry,
}: {
  lang: Locale;
  quests: MemberHomeQuest[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations('HomeFeed');
  return (
    <section
      className="flex min-w-0 flex-col gap-3"
      aria-labelledby={MY_QUESTS_ID}
    >
      <HomeSectionHeader
        id={MY_QUESTS_ID}
        title={t('myQuestsTitle', { count: quests.length })}
        seeAllHref={`/${lang}/home/quests`}
      />
      {loading ? (
        <HomeRowsSkeleton rowHeight={113} />
      ) : failed ? (
        <HomeSectionError section={t('sectionQuests')} onRetry={onRetry} />
      ) : quests.length === 0 ? (
        <div className="flex min-w-0 flex-col items-center gap-3 border border-border bg-card px-5 py-7 text-center">
          <p className="text-[13px] text-muted-foreground">
            {t('questsEmpty')}
          </p>
          <HomeOutlineLink href={`/${lang}/network/quests`}>
            {t('browseQuests')}
          </HomeOutlineLink>
        </div>
      ) : (
        <HomeScrollList maxHeight={334} label={t('questsList')}>
          <HomeQuestList quests={quests} lang={lang} />
        </HomeScrollList>
      )}
    </section>
  );
}
