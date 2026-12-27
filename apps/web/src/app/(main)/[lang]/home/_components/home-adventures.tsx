'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Calendar, Flag } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import {
  memberHomeMilestoneProgress,
  type MemberHomeAdventures,
  type MemberHomeMilestone,
  type MemberHomeTask,
} from '@hypha-platform/core/member-home-feed';
import { spaceQuestDetailHref } from '@hypha-platform/core/client';
import { formatQuestTargetShort } from '@hypha-platform/core/space/overview-ops';
import { SPACE_SECTION_NAV_ICONS } from '@hypha-platform/epics';
import type { Locale } from '@hypha-platform/i18n';
import { cn } from '@hypha-platform/ui-utils';

import { HomeQuestList } from './home-quests';
import {
  HOME_ACTION_TEXT,
  HomeComingSoon,
  HomeGroupTitle,
  HomeRowsSkeleton,
  HomeScrollList,
  HomeSectionError,
  HomeSectionHeader,
  HomeSpaceLine,
  HomeTag,
} from './home-ui';

export const MY_ADVENTURES_ID = 'my-adventures';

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

function RowShell({
  testId,
  href,
  action,
  title,
  children,
}: {
  testId: string;
  href: string;
  action: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div
      className="relative flex min-w-0 items-center gap-6 border-b border-border bg-card px-5 py-4 transition-colors last:border-b-0 hover:bg-secondary/60"
      data-testid={testId}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="min-w-0 truncate text-[15px] font-medium text-foreground">
          {title}
        </p>
        {children}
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
        {action}
        <span className="sr-only">: {title}</span>
      </Link>
    </div>
  );
}

function QuestContext({ name }: { name: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1 text-[12px] text-muted-foreground">
      <Flag className="size-3 shrink-0" strokeWidth={1.5} aria-hidden />
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}

function DueDate({ label }: { label: string | null }) {
  if (!label) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground">
      <Calendar className="size-3" strokeWidth={1.5} aria-hidden />
      {label}
    </span>
  );
}

/**
 * A milestone the viewer is responsible for: its quest, status, due date and
 * how many of its tasks are done. Opens the quest, where milestones are listed.
 */
export function HomeMilestoneRow({
  milestone,
  lang,
}: {
  milestone: MemberHomeMilestone;
  lang: Locale;
}) {
  const t = useTranslations('HomeFeed');
  const dueLabel = useDueLabel()(milestone.dueDate);
  const percent = memberHomeMilestoneProgress(milestone);
  return (
    <RowShell
      testId="home-milestone-row"
      href={milestoneHref(lang, milestone)}
      action={t('openQuest')}
      title={milestone.name}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <HomeSpaceLine
          logo={milestone.spaceLogo}
          title={milestone.spaceTitle}
          size={16}
          className="gap-1.5"
        />
        <QuestContext name={milestone.questName} />
        <HomeTag>
          {milestone.status === 'in_progress'
            ? t('milestoneInProgress')
            : t('milestoneNotStarted')}
        </HomeTag>
        <DueDate label={dueLabel} />
      </div>
      {milestone.tasks.total > 0 ? (
        <div className="flex w-full max-w-[280px] flex-col gap-1.5">
          <span className="text-[12px] text-muted-foreground">
            {t('milestoneTasksDone', {
              done: Math.min(milestone.tasks.done, milestone.tasks.total),
              total: milestone.tasks.total,
            })}
          </span>
          <span
            className="block h-1 w-full overflow-hidden bg-secondary"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <span
              className="block h-full bg-primary"
              style={{ width: `${percent}%` }}
            />
          </span>
        </div>
      ) : null}
    </RowShell>
  );
}

/** A task assigned to the viewer: its quest and milestone, status and due date. */
export function HomeTaskRow({
  task,
  lang,
}: {
  task: MemberHomeTask;
  lang: Locale;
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
    <RowShell
      testId="home-task-row"
      href={taskHref(lang, task)}
      action={t('openTask')}
      title={task.title}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <HomeSpaceLine
          logo={task.spaceLogo}
          title={task.spaceTitle}
          size={16}
          className="gap-1.5"
        />
        <QuestContext name={`${task.questName} · ${task.milestoneName}`} />
        <HomeTag>{status}</HomeTag>
        <DueDate label={dueLabel} />
      </div>
    </RowShell>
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
    <div className="flex min-w-0 flex-col border border-border">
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
    <div className="flex min-w-0 flex-col border border-border">
      {tasks.map((task) => (
        <HomeTaskRow key={task.id} task={task} lang={lang} />
      ))}
    </div>
  );
}

/** One of the three parts of My adventures, with its own empty line or retry. */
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

/**
 * My adventures: quests the viewer is part of (leads first), milestones they
 * are responsible for and tasks assigned to them, in that order.
 */
export function HomeAdventuresSection({
  lang,
  adventures,
  failed,
  loading,
  onRetry,
}: {
  lang: Locale;
  adventures: MemberHomeAdventures;
  failed: { quests: boolean; milestones: boolean; tasks: boolean };
  loading: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations('HomeFeed');
  const nothing =
    adventures.total === 0 &&
    !failed.quests &&
    !failed.milestones &&
    !failed.tasks;
  return (
    <section
      className="flex min-w-0 flex-col gap-3"
      aria-labelledby={MY_ADVENTURES_ID}
    >
      <HomeSectionHeader
        id={MY_ADVENTURES_ID}
        title={t('myAdventuresTitle', { count: adventures.total })}
        icon={SPACE_SECTION_NAV_ICONS.quests}
        seeAllHref={`/${lang}/home/adventures`}
      />
      {loading ? (
        <HomeRowsSkeleton rowHeight={113} />
      ) : nothing ? (
        <div
          className="flex min-w-0 flex-col items-center gap-3 border border-border bg-card px-5 py-7 text-center"
          data-testid="home-adventures-empty"
        >
          <p className="text-[13px] text-muted-foreground">
            {t('adventuresEmpty')}
          </p>
          <HomeComingSoon>{t('browseQuestsComingSoon')}</HomeComingSoon>
        </div>
      ) : (
        <div className="flex min-w-0 flex-col gap-5">
          <HomeAdventureGroup
            id="my-adventures-quests"
            level={3}
            title={t('groupQuestsPartOf')}
            count={adventures.quests.length}
            failed={failed.quests}
            sectionLabel={t('sectionQuests')}
            onRetry={onRetry}
            empty={t('questsPartOfEmpty')}
          >
            <HomeScrollList
              maxHeight={334}
              visibleItems={3}
              peek={24}
              label={t('groupQuestsPartOf')}
            >
              <HomeQuestList
                quests={adventures.quests}
                lang={lang}
                showStatus={false}
              />
            </HomeScrollList>
          </HomeAdventureGroup>
          <HomeAdventureGroup
            id="my-adventures-milestones"
            level={3}
            title={t('groupMilestonesResponsible')}
            count={adventures.milestones.length}
            failed={failed.milestones}
            sectionLabel={t('sectionMilestones')}
            onRetry={onRetry}
            empty={t('milestonesResponsibleEmpty')}
          >
            <HomeScrollList
              maxHeight={334}
              visibleItems={3}
              peek={24}
              label={t('groupMilestonesResponsible')}
            >
              <HomeMilestoneList
                milestones={adventures.milestones}
                lang={lang}
              />
            </HomeScrollList>
          </HomeAdventureGroup>
          <HomeAdventureGroup
            id="my-adventures-tasks"
            level={3}
            title={t('groupTasksAssigned')}
            count={adventures.tasks.length}
            failed={failed.tasks}
            sectionLabel={t('sectionTasks')}
            onRetry={onRetry}
            empty={t('tasksAssignedEmpty')}
          >
            <HomeScrollList
              maxHeight={270}
              visibleItems={3}
              peek={24}
              label={t('groupTasksAssigned')}
            >
              <HomeTaskList tasks={adventures.tasks} lang={lang} />
            </HomeScrollList>
          </HomeAdventureGroup>
        </div>
      )}
    </section>
  );
}
