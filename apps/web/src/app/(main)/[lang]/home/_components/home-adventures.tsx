'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Calendar, Flag } from 'lucide-react';
import { useFormatter, useLocale, useNow, useTranslations } from 'next-intl';
import type { HomeWidgetSlot } from '@hypha-platform/core/home-layout';
import {
  memberHomeAdventureItems,
  memberHomeMilestoneProgress,
  memberHomeQuestDate,
  memberHomeQuestGroup,
  memberHomeQuestProgress,
  type MemberHomeAdventureItem,
  type MemberHomeAdventures,
  type MemberHomeMilestone,
  type MemberHomeQuest,
  type MemberHomeTask,
} from '@hypha-platform/core/member-home-feed';
import { spaceQuestDetailHref } from '@hypha-platform/core/client';
import { formatQuestTargetShort } from '@hypha-platform/core/space/overview-ops';
import { SPACE_SECTION_NAV_ICONS } from '@hypha-platform/epics';
import type { Locale } from '@hypha-platform/i18n';

import {
  HOME_ROW_LIST,
  HomeComingSoon,
  HomeFilterTabs,
  HomeGroupTitle,
  HomeLoadMoreList,
  HomeRow,
  HomeRowMeta,
  HomeRowProgress,
  HomeRowTitle,
  HomeSectionError,
  HomeSpaceLine,
  HomeTag,
  type HomeTagTone,
  HomeTextAction,
  HomeWidget,
  HomeWidgetEmpty,
} from './home-ui';

export const MY_ADVENTURES_ID = 'my-adventures';

export function questHref(lang: string, quest: MemberHomeQuest) {
  return spaceQuestDetailHref(lang, quest.spaceSlug, quest.slug);
}

/** Where the milestones of a quest are listed: its Overview. */
export function milestoneHref(lang: string, milestone: MemberHomeMilestone) {
  return spaceQuestDetailHref(lang, milestone.spaceSlug, milestone.questSlug);
}

export function taskHref(lang: string, task: MemberHomeTask) {
  return spaceQuestDetailHref(
    lang,
    task.spaceSlug,
    task.questSlug,
    'tasks',
    encodeURIComponent(task.slug),
  );
}

function useDueLabel() {
  const t = useTranslations('HomeFeed');
  const locale = useLocale();
  return (date: string | null): string | null => {
    const short = date ? formatQuestTargetShort(date, locale) : null;
    return short ? t('questDue', { date: short }) : null;
  };
}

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

function QuestContext({ name }: { name: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <Flag className="size-3 shrink-0" strokeWidth={1.5} aria-hidden />
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}

/** The one date a row shows. Nothing when the item has none. */
function DueDate({ label }: { label: string | null }) {
  if (!label) return null;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1"
      data-testid="home-adventure-date"
    >
      <Calendar className="size-3" strokeWidth={1.5} aria-hidden />
      {label}
    </span>
  );
}

/**
 * The frame of every adventure row: the whole row is the link to the quest,
 * milestone or task, in a new tab so Home stays where it was. The kind pill
 * has its own colour per kind; the role and status pills stay neutral. In the rail the
 * row keeps its title, one date and the bar; the space and context lines go.
 */
function AdventureRow({
  slot,
  testId,
  href,
  kind,
  title,
  space,
  context,
  tags,
  date,
  progress,
}: {
  slot: HomeWidgetSlot;
  testId: string;
  href: string;
  kind: { label: string; tone: HomeTagTone };
  title: string;
  space: { logo: MemberHomeTask['spaceLogo']; title: string };
  context?: ReactNode;
  tags?: ReactNode;
  date: string | null;
  progress?: { percent: number; label: string } | null;
}) {
  return (
    <HomeRow slot={slot} href={href} newTab testId={testId}>
      <HomeRowMeta>
        <HomeSpaceLine
          logo={space.logo}
          title={space.title}
          size={20}
          textClassName="font-medium text-foreground"
        />
        <HomeTag tone={kind.tone}>{kind.label}</HomeTag>
        {tags}
        {slot === 'main' ? context : null}
        <DueDate label={date} />
      </HomeRowMeta>
      <HomeRowTitle slot={slot}>{title}</HomeRowTitle>
      {progress ? (
        <HomeRowProgress
          slot={slot}
          percent={progress.percent}
          label={progress.label}
        />
      ) : null}
    </HomeRow>
  );
}

/**
 * A quest the viewer is part of: their role (LEAD or MEMBER), one date and
 * the milestone bar. Home lists only active quests, so it leaves the status
 * out; the SEE ALL page shows it.
 */
export function HomeQuestRow({
  quest,
  lang,
  slot = 'main',
  showStatus = true,
}: {
  quest: MemberHomeQuest;
  lang: Locale;
  slot?: HomeWidgetSlot;
  showStatus?: boolean;
}) {
  const t = useTranslations('HomeFeed');
  const dateLabel = useQuestDateLabel()(quest);
  const progress = memberHomeQuestProgress(quest);
  const group = memberHomeQuestGroup(quest.status);
  const status =
    group === 'proposed'
      ? t('statusProposed')
      : group === 'completed'
      ? t('statusCompleted')
      : quest.status === 'paused'
      ? t('statusPaused')
      : t('statusActive');
  return (
    <AdventureRow
      slot={slot}
      testId="home-quest-row"
      href={questHref(lang, quest)}
      kind={{ label: t('kindQuest'), tone: 'quest' }}
      title={quest.name}
      space={{ logo: quest.spaceLogo, title: quest.spaceTitle }}
      tags={
        <>
          <HomeTag>
            {quest.role === 'lead' ? t('roleLead') : t('roleMember')}
          </HomeTag>
          {showStatus ? <HomeTag>{status}</HomeTag> : null}
        </>
      }
      date={dateLabel}
      progress={
        progress.total > 0 || progress.notStarted
          ? {
              percent: progress.percent,
              label: progress.notStarted
                ? t('notStarted')
                : t('milestoneProgress', {
                    current: progress.current,
                    total: progress.total,
                  }),
            }
          : null
      }
    />
  );
}

/**
 * A milestone the viewer is responsible for: its quest, due date and how many
 * of its tasks are done. Opens the quest, where milestones are listed.
 */
export function HomeMilestoneRow({
  milestone,
  lang,
  slot = 'main',
  showStatus = true,
}: {
  milestone: MemberHomeMilestone;
  lang: Locale;
  slot?: HomeWidgetSlot;
  showStatus?: boolean;
}) {
  const t = useTranslations('HomeFeed');
  const dueLabel = useDueLabel()(milestone.dueDate);
  return (
    <AdventureRow
      slot={slot}
      testId="home-milestone-row"
      href={milestoneHref(lang, milestone)}
      kind={{ label: t('kindMilestone'), tone: 'milestone' }}
      title={milestone.name}
      space={{ logo: milestone.spaceLogo, title: milestone.spaceTitle }}
      context={<QuestContext name={milestone.questName} />}
      tags={
        showStatus ? (
          <HomeTag>
            {milestone.status === 'in_progress'
              ? t('milestoneInProgress')
              : t('milestoneNotStarted')}
          </HomeTag>
        ) : null
      }
      date={dueLabel}
      progress={
        milestone.tasks.total > 0
          ? {
              percent: memberHomeMilestoneProgress(milestone),
              label: t('milestoneTasksDone', {
                done: Math.min(milestone.tasks.done, milestone.tasks.total),
                total: milestone.tasks.total,
              }),
            }
          : null
      }
    />
  );
}

/** A task assigned to the viewer: its quest and milestone and the due date. */
export function HomeTaskRow({
  task,
  lang,
  slot = 'main',
  showStatus = true,
}: {
  task: MemberHomeTask;
  lang: Locale;
  slot?: HomeWidgetSlot;
  showStatus?: boolean;
}) {
  const t = useTranslations('HomeFeed');
  const dueLabel = useDueLabel()(task.milestoneDueDate);
  const status =
    task.status === 'in_progress'
      ? t('taskInProgress')
      : task.status === 'in_review'
      ? t('taskInReview')
      : t('taskTodo');
  return (
    <AdventureRow
      slot={slot}
      testId="home-task-row"
      href={taskHref(lang, task)}
      kind={{ label: t('kindTask'), tone: 'task' }}
      title={task.title}
      space={{ logo: task.spaceLogo, title: task.spaceTitle }}
      context={
        <QuestContext name={`${task.questName} · ${task.milestoneName}`} />
      }
      tags={showStatus ? <HomeTag>{status}</HomeTag> : null}
      date={dueLabel}
    />
  );
}

export function HomeQuestList({
  quests,
  lang,
  showStatus,
}: {
  quests: MemberHomeQuest[];
  lang: Locale;
  showStatus?: boolean;
}) {
  return (
    <div className={HOME_ROW_LIST}>
      {quests.map((quest) => (
        <HomeQuestRow
          key={quest.id}
          quest={quest}
          lang={lang}
          showStatus={showStatus}
        />
      ))}
    </div>
  );
}

export function HomeMilestoneList({
  milestones,
  lang,
}: {
  milestones: MemberHomeMilestone[];
  lang: Locale;
}) {
  return (
    <div className={HOME_ROW_LIST}>
      {milestones.map((milestone) => (
        <HomeMilestoneRow
          key={milestone.id}
          milestone={milestone}
          lang={lang}
        />
      ))}
    </div>
  );
}

export function HomeTaskList({
  tasks,
  lang,
}: {
  tasks: MemberHomeTask[];
  lang: Locale;
}) {
  return (
    <div className={HOME_ROW_LIST}>
      {tasks.map((task) => (
        <HomeTaskRow key={task.id} task={task} lang={lang} />
      ))}
    </div>
  );
}

/** One of the three parts of the My adventures page, with its own empty line or retry. */
export function HomeAdventureGroup({
  id,
  title,
  count,
  failed,
  sectionLabel,
  onRetry,
  empty,
  level,
  children,
}: {
  id: string;
  title: string;
  count: number;
  failed: boolean;
  sectionLabel: string;
  onRetry: () => void;
  empty: string;
  level: 2 | 3;
  children: ReactNode;
}) {
  return (
    <section
      className="flex min-w-0 flex-col gap-2.5"
      aria-labelledby={id}
      data-testid={`home-adventures-${id}`}
    >
      <HomeGroupTitle id={id} title={title} count={count} level={level} />
      {failed ? (
        <HomeSectionError section={sectionLabel} onRetry={onRetry} />
      ) : count === 0 ? (
        <p className="border border-border bg-card px-5 py-4 text-[13px] text-muted-foreground">
          {empty}
        </p>
      ) : (
        children
      )}
    </section>
  );
}

function AdventureItemRow({
  item,
  lang,
  slot,
}: {
  item: MemberHomeAdventureItem;
  lang: Locale;
  slot: HomeWidgetSlot;
}) {
  if (item.kind === 'task') {
    return (
      <HomeTaskRow
        task={item.task}
        lang={lang}
        slot={slot}
        showStatus={false}
      />
    );
  }
  if (item.kind === 'milestone') {
    return (
      <HomeMilestoneRow
        milestone={item.milestone}
        lang={lang}
        slot={slot}
        showStatus={false}
      />
    );
  }
  return (
    <HomeQuestRow
      quest={item.quest}
      lang={lang}
      slot={slot}
      showStatus={false}
    />
  );
}

/** What My adventures lists: everything, or one kind of item. */
export type HomeAdventureFilter = 'all' | MemberHomeAdventureItem['kind'];

/**
 * My adventures: active quests the viewer is part of, open milestones they
 * are responsible for and open tasks assigned to them, as one list with
 * whatever is due soonest first. Every row is a link; there are no buttons.
 * The filters under the header are the ones of Waiting on you: one choice at
 * a time, everything to begin with, and a kind that has nothing says so.
 */
export function HomeAdventuresWidget({
  lang,
  slot,
  adventures,
  failed,
  spaceFiltered,
  onClearSpaces,
  onRetry,
}: {
  lang: Locale;
  slot: HomeWidgetSlot;
  adventures: MemberHomeAdventures;
  failed: { quests: boolean; milestones: boolean; tasks: boolean };
  spaceFiltered: boolean;
  onClearSpaces: () => void;
  onRetry: () => void;
}) {
  const t = useTranslations('HomeFeed');
  const [filter, setFilter] = useState<HomeAdventureFilter>('all');
  const all = useMemo(() => memberHomeAdventureItems(adventures), [adventures]);
  const items = useMemo(
    () => (filter === 'all' ? all : all.filter((item) => item.kind === filter)),
    [all, filter],
  );
  // A part that failed to load shows its retry under its own filter and under
  // All, and no number: how many there are is not known, and 0 would be a claim.
  const failedSections = [
    failed.quests && (filter === 'all' || filter === 'quest')
      ? t('sectionQuests')
      : null,
    failed.milestones && (filter === 'all' || filter === 'milestone')
      ? t('sectionMilestones')
      : null,
    failed.tasks && (filter === 'all' || filter === 'task')
      ? t('sectionTasks')
      : null,
  ].filter((section): section is string => section !== null);

  const empty = () => {
    if (spaceFiltered) return t('adventuresEmptyFiltered');
    if (filter === 'quest') return t('adventuresQuestsEmpty');
    if (filter === 'milestone') return t('milestonesResponsibleEmpty');
    if (filter === 'task') return t('tasksAssignedEmpty');
    return t('adventuresEmpty');
  };

  return (
    <HomeWidget
      id={MY_ADVENTURES_ID}
      widget="my-adventures"
      slot={slot}
      title={t('myAdventuresTitle', { count: all.length })}
      icon={SPACE_SECTION_NAV_ICONS.quests}
      subtitle={t('adventuresSubtitle')}
      seeAllHref={`/${lang}/home/adventures`}
    >
      <HomeFilterTabs
        value={filter}
        onChange={setFilter}
        label={t('adventuresFilterLabel')}
        testId="home-adventures-filter"
        tabs={[
          { key: 'all', label: t('filterAll'), count: all.length },
          {
            key: 'quest',
            label: t('kindQuest'),
            count: failed.quests ? undefined : adventures.quests.length,
          },
          {
            key: 'milestone',
            label: t('kindMilestone'),
            count: failed.milestones ? undefined : adventures.milestones.length,
          },
          {
            key: 'task',
            label: t('kindTask'),
            count: failed.tasks ? undefined : adventures.tasks.length,
          },
        ]}
      />
      {failedSections.map((section) => (
        <HomeSectionError key={section} section={section} onRetry={onRetry} />
      ))}
      {items.length === 0 ? (
        failedSections.length > 0 ? null : (
          <HomeWidgetEmpty
            testId="home-adventures-empty"
            action={
              spaceFiltered ? (
                <HomeTextAction onClick={onClearSpaces}>
                  {t('clearFilter')}
                </HomeTextAction>
              ) : filter === 'all' ? (
                <HomeComingSoon>{t('browseQuestsComingSoon')}</HomeComingSoon>
              ) : undefined
            }
          >
            {empty()}
          </HomeWidgetEmpty>
        )
      ) : (
        <HomeLoadMoreList
          items={items}
          itemKey={(item) => item.key}
          label={t('adventuresList')}
          resetKey={filter}
          renderItem={(item) => (
            <AdventureItemRow item={item} lang={lang} slot={slot} />
          )}
        />
      )}
    </HomeWidget>
  );
}
