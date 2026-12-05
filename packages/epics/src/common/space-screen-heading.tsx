'use client';

import type { ComponentType, ReactNode } from 'react';
import {
  Bell,
  CalendarDays,
  ChartColumn,
  Coins,
  Compass,
  FileCheck2,
  HandCoins,
  History,
  KanbanSquare,
  MessagesSquare,
  Navigation,
  Radio,
  Scroll,
  Sparkles,
  UsersRound,
  Wallet,
  Zap,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import { resolveSpaceScreenLabel } from '@hypha-platform/core/space/screen-layout';
import type { SpaceScreenLayoutKey } from '@hypha-platform/core/space/screen-layout';
import { cn } from '@hypha-platform/ui-utils';

/** Space screens that get the human title treatment. */
export type SpaceTitleScreen =
  | 'agreements'
  | 'members'
  | 'treasury'
  | 'wallet'
  | 'messages'
  | 'signals'
  | 'calendar'
  | 'quests'
  | 'pipeline'
  | 'energy'
  | 'compass'
  | 'ecosystem'
  | 'memory'
  | 'rewards';

/** Overview sections that use the same title structure. */
export type DashboardTitleSection =
  | 'people'
  | 'around'
  | 'ask'
  | 'needs'
  | 'signals'
  | 'quarter'
  | 'activity'
  | 'calendar'
  | 'governance'
  | 'ecosystem'
  | 'treasury'
  | 'holdings';

export type SpaceTitleIcon = SpaceTitleScreen | DashboardTitleSection;

type IconProps = { className?: string; strokeWidth?: number };

const LAYOUT_KEY: Partial<Record<SpaceTitleScreen, SpaceScreenLayoutKey>> = {
  agreements: 'agreements',
  members: 'members',
  treasury: 'treasury',
  wallet: 'wallet',
  messages: 'messages',
  signals: 'coherence',
  calendar: 'calendar',
  quests: 'quests',
  pipeline: 'pipeline',
  energy: 'energy',
  compass: 'context',
  ecosystem: 'ecosystem-navigation',
  memory: 'memory',
};

function MemoryIcon({ className, strokeWidth = 1.25 }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      className={className}
      aria-hidden
    >
      <rect x="4" y="4" width="16" height="16" />
      <path d="M9 4v16M15 4v16M4 9h16M4 15h16" />
    </svg>
  );
}

const ICONS: Record<SpaceTitleIcon, ComponentType<IconProps>> = {
  agreements: FileCheck2,
  members: UsersRound,
  treasury: Coins,
  wallet: Wallet,
  messages: MessagesSquare,
  signals: Radio,
  calendar: CalendarDays,
  quests: Scroll,
  pipeline: KanbanSquare,
  energy: Zap,
  compass: Compass,
  ecosystem: Navigation,
  memory: MemoryIcon,
  rewards: HandCoins,
  people: UsersRound,
  around: Radio,
  ask: Sparkles,
  needs: Bell,
  quarter: ChartColumn,
  activity: History,
  governance: FileCheck2,
  holdings: Wallet,
};

function formatCount(count?: number | null, lang?: string): string | null {
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
    return null;
  }
  return Intl.NumberFormat(lang).format(count);
}

type SpaceScreenHeadingProps = {
  icon?: SpaceTitleIcon;
  eyebrow: string;
  detail?: string;
  title: string;
  count?: number | null;
  lang?: string;
  actions?: ReactNode;
  as?: 'h1' | 'h2';
  titleId?: string;
  className?: string;
};

/**
 * Space-screen title: a small uppercase label, then a short human sentence.
 * `CATEGORY · what this screen is for` sits above the sentence.
 */
export function SpaceScreenHeading({
  icon,
  eyebrow,
  detail,
  title,
  count,
  lang,
  actions,
  as: Heading = 'h1',
  titleId,
  className,
}: SpaceScreenHeadingProps) {
  const Icon = icon ? ICONS[icon] : null;
  const formattedCount = formatCount(count, lang);
  const detailText = detail?.trim();

  return (
    <header className={cn('craft-page-header', className)}>
      <div className="flex w-full min-w-0 items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-1 font-medium uppercase tracking-[0.14em] text-neutral-11">
            {Icon ? (
              <Icon
                className="size-3.5 shrink-0"
                strokeWidth={1.25}
                aria-hidden
              />
            ) : null}
            <span>{eyebrow}</span>
            {detailText ? (
              <span aria-hidden className="shrink-0">
                ·
              </span>
            ) : null}
            {detailText ? <span>{detailText}</span> : null}
          </p>
          <Heading id={titleId} className="craft-page-title text-6 font-medium">
            {title}
            {formattedCount ? (
              <span className="ml-2 text-4 font-normal tracking-normal text-muted-foreground">
                | {formattedCount}
              </span>
            ) : null}
          </Heading>
        </div>
        {actions ? (
          <div className="flex shrink-0 items-center gap-2">{actions}</div>
        ) : null}
      </div>
    </header>
  );
}

type Translator = (key: string) => string;

export function dashboardTitleCopy(
  t: Translator,
  section: DashboardTitleSection,
): { eyebrow: string; detail: string; title: string } {
  return {
    eyebrow: t(`dashboard.${section}.eyebrow`),
    detail: t(`dashboard.${section}.detail`),
    title: t(`dashboard.${section}.title`),
  };
}

type SpaceScreenTitleProps = {
  spaceSlug: string;
  screen: SpaceTitleScreen;
  /** Replaces the sentence when a screen configured its own title. */
  title?: string;
  count?: number | null;
  lang?: string;
  actions?: ReactNode;
  filters?: ReactNode;
  as?: 'h1' | 'h2';
  titleId?: string;
  className?: string;
};

/** Page title for one space screen, including a space's own name for it. */
export function SpaceScreenTitle({
  spaceSlug,
  screen,
  title,
  count,
  lang,
  actions,
  filters,
  as,
  titleId,
  className,
}: SpaceScreenTitleProps) {
  const t = useTranslations('SpaceTitles');
  const locale = useLocale();
  const { space } = useSpaceBySlug(spaceSlug);
  const fallbackEyebrow = t(`${screen}.eyebrow`);
  const layoutKey = LAYOUT_KEY[screen];
  const eyebrow = layoutKey
    ? resolveSpaceScreenLabel(
        space?.screenLayout?.labels,
        layoutKey,
        locale,
        fallbackEyebrow,
      )
    : fallbackEyebrow;
  const sentence = title?.trim() || t(`${screen}.title`);

  return (
    <div className="flex flex-col gap-3">
      <SpaceScreenHeading
        icon={screen}
        eyebrow={eyebrow}
        detail={t(`${screen}.detail`)}
        title={sentence}
        count={count}
        lang={lang}
        actions={actions}
        as={as}
        titleId={titleId}
        className={className}
      />
      {filters ? <div>{filters}</div> : null}
    </div>
  );
}
