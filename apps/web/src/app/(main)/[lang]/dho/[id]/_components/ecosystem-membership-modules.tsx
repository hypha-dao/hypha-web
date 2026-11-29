'use client';

import Link from 'next/link';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useMe } from '@hypha-platform/core/client';
import {
  getAgentAvatarInitials,
  tagGroupAccentClass,
  useMemberDirectoryConnect,
  useMobilizedAiAgents,
} from '@hypha-platform/epics';
import { Avatar, AvatarFallback, AvatarImage } from '@hypha-platform/ui';
import { useMembers } from '@web/hooks/use-members';

/** Same 32px circle as the “In this space” portraits (`PersonAvatar` size `md`). */
const AVATAR_SIZE_PX = 32;
/** `gap-2` — same 8px gap as the home portrait row. Theme `--spacing-2`. */
const AVATAR_GAP_PX = 8;
/**
 * Clear space after the last circle before +N.
 * Matches `gap-3` (theme `--spacing-3`).
 */
const COUNT_GAP_PX = 12;
/** Width reserved for the "+NNN" label itself, not including COUNT_GAP_PX. */
const OVERFLOW_COUNT_RESERVE_PX = 40;
const MAX_VISIBLE_PREVIEW_COUNT = 8;

type MembershipPreview = {
  id: string;
  label: string;
  imageUrl?: string | null;
  initials?: string;
  accentClassName?: string;
  caption?: string;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
};

type EcosystemMembershipModulesProps = {
  spaceSlug: string;
  /** Current space name — vertically centered on the label and avatar group. */
  spaceTitle?: string;
  /** Visit / add (and similar) controls — sits on the same header row. */
  trailing?: ReactNode;
};

function fitVisibleAvatarCount(containerWidth: number, total: number): number {
  if (total <= 0 || containerWidth <= 0) return 0;

  for (
    let count = Math.min(total, MAX_VISIBLE_PREVIEW_COUNT);
    count >= 1;
    count -= 1
  ) {
    const stackWidth = count * AVATAR_SIZE_PX + (count - 1) * AVATAR_GAP_PX;
    const badgeWidth =
      count < total ? COUNT_GAP_PX + OVERFLOW_COUNT_RESERVE_PX : 0;
    if (stackWidth + badgeWidth <= containerWidth) {
      return count;
    }
  }

  return 1;
}

function MembershipAvatarFace({ member }: { member: MembershipPreview }) {
  if (member.accentClassName) {
    return (
      <div
        title={member.label}
        className={`flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full font-semibold ${member.accentClassName}`}
        aria-hidden={Boolean(member.onClick || member.href)}
      >
        {member.initials ?? member.label.slice(0, 2).toUpperCase()}
      </div>
    );
  }

  return (
    <Avatar
      className="h-[32px] w-[32px] shrink-0 rounded-full border border-border/70"
      title={member.label}
    >
      <AvatarImage
        alt={member.label}
        className="rounded-full object-cover"
        src={member.imageUrl || undefined}
      />
      <AvatarFallback aria-hidden className="rounded-full text-[10px]">
        {(member.initials ?? member.label.slice(0, 2)).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  );
}

function MembershipAvatar({ member }: { member: MembershipPreview }) {
  const interactiveClass =
    'inline-flex shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default';

  if (member.onClick) {
    return (
      <button
        type="button"
        disabled={member.disabled}
        title={member.label}
        aria-label={member.label}
        className={interactiveClass}
        onClick={member.onClick}
      >
        <MembershipAvatarFace member={member} />
      </button>
    );
  }

  if (member.href) {
    return (
      <Link
        href={member.href}
        title={member.label}
        aria-label={member.label}
        className={interactiveClass}
      >
        <MembershipAvatarFace member={member} />
      </Link>
    );
  }

  return <MembershipAvatarFace member={member} />;
}

function MembershipStack({
  members,
  emptyLabel,
  overflowHref,
}: {
  members: MembershipPreview[];
  emptyLabel: string;
  overflowHref?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState(
    Math.min(members.length, MAX_VISIBLE_PREVIEW_COUNT),
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      setVisibleCount(fitVisibleAvatarCount(el.clientWidth, members.length));
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [members.length]);

  if (members.length === 0) {
    return <p className="craft-meta text-pretty md:truncate">{emptyLabel}</p>;
  }

  if (members.some((member) => member.caption)) {
    return (
      <ul className="flex min-w-0 flex-col gap-2">
        {members.slice(0, MAX_VISIBLE_PREVIEW_COUNT).map((member) => (
          <li key={member.id} className="flex min-w-0 items-center gap-2">
            <MembershipAvatar member={member} />
            <span className="min-w-0 truncate text-1 text-neutral-11">
              {member.caption}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  const visible = members.slice(0, visibleCount);
  const overflow = members.length - visible.length;

  return (
    <div
      ref={containerRef}
      className="flex w-full min-h-[32px] min-w-0 items-center gap-3"
    >
      <div className="flex min-w-0 gap-2 overflow-hidden">
        {visible.map((member) => (
          <MembershipAvatar key={member.id} member={member} />
        ))}
      </div>
      {overflow > 0 ? (
        overflowHref ? (
          <Link
            href={overflowHref}
            className="shrink-0 text-1 font-medium text-muted-foreground hover:text-foreground hover:underline"
          >
            +{overflow}
          </Link>
        ) : (
          <span className="shrink-0 text-1 font-medium text-muted-foreground">
            +{overflow}
          </span>
        )
      ) : null}
    </div>
  );
}

const MODULE_COLUMN_START = [
  'md:col-start-2',
  'md:col-start-3',
  'md:col-start-4',
] as const;

/** Title is column 1. Trailing actions follow the last visible module. */
const TRAILING_COLUMN_START = [
  'md:col-start-2',
  'md:col-start-3',
  'md:col-start-4',
  'md:col-start-5',
] as const;

const MEMBERSHIP_GRID_COLUMNS = [
  'md:[grid-template-columns:fit-content(14rem)_auto]',
  'md:[grid-template-columns:fit-content(14rem)_minmax(0,1fr)_auto]',
  'md:[grid-template-columns:fit-content(14rem)_repeat(2,minmax(0,1fr))_auto]',
  'md:[grid-template-columns:fit-content(14rem)_repeat(3,minmax(0,1fr))_auto]',
] as const;

/** Shared by the label and avatar cells so the desktop column divider stays continuous. */
function membershipColumnClass(index: number, count: number): string {
  if (index <= 0) return 'min-w-0 md:pe-4';
  if (index >= count - 1) {
    return 'min-w-0 md:border-s md:border-border/50 md:ps-4 md:pe-2';
  }
  return 'min-w-0 md:border-s md:border-border/50 md:px-4';
}

/**
 * Below md the space name and actions share one line and the groups stack
 * under that name. From md up, one row: the name is vertically centered on
 * the label + avatar group, labels share a line, avatars sit under them.
 */
const MEMBERSHIP_ROW_CLASS =
  'flex min-w-0 flex-col gap-3 border-b border-border/50 py-2.5 md:grid md:gap-0 md:overflow-x-auto';

export function EcosystemMembershipModules({
  spaceSlug,
  spaceTitle,
  trailing,
}: EcosystemMembershipModulesProps) {
  const t = useTranslations('SelectNavigationAction');
  const tCoherence = useTranslations('CoherenceTab');
  const format = useFormatter();
  const lang = useLocale();
  const { person: me } = useMe();
  const mobilizedAgents = useMobilizedAiAgents(spaceSlug);
  const { persons, spaces, isLoading } = useMembers({
    spaceSlug,
    paginationDisabled: true,
    energySharingOnly: true,
  });

  const people = useMemo(() => persons.data ?? [], [persons.data]);
  const { openChat, notice } = useMemberDirectoryConnect(people);

  const individuals = useMemo<MembershipPreview[]>(
    () =>
      people.map((person) => {
        const label =
          [person.name, person.surname].filter(Boolean).join(' ') ||
          person.nickname ||
          person.slug ||
          t('navigation.unnamedMember');
        const canChat = person.id !== me?.id;
        return {
          id: `person-${person.id}`,
          label,
          imageUrl: person.avatarUrl,
          initials: label.slice(0, 2),
          disabled: !canChat,
          onClick: canChat
            ? () => {
                void openChat(person);
              }
            : undefined,
        };
      }),
    [me?.id, openChat, people, t],
  );

  const memberSpaces = useMemo<MembershipPreview[]>(
    () =>
      (spaces.data ?? []).map((space) => ({
        id: `space-${space.id}`,
        label: space.title,
        imageUrl: space.logoUrl,
        initials: space.title.slice(0, 2),
        href: space.slug ? `/${lang}/dho/${space.slug}/overview` : undefined,
      })),
    [lang, spaces.data],
  );

  const agents = useMemo<MembershipPreview[]>(
    () =>
      mobilizedAgents.map((agent) => {
        const label = tCoherence(agent.role);
        const usedAt = new Date(agent.lastMobilizedAt);
        return {
          id: `agent-${agent.id}`,
          label,
          initials: getAgentAvatarInitials(label),
          accentClassName: tagGroupAccentClass(agent.tagGroup),
          caption: Number.isNaN(usedAt.getTime())
            ? undefined
            : t('navigation.agentLastActive', {
                date: format.dateTime(usedAt, { dateStyle: 'medium' }),
              }),
        };
      }),
    [format, mobilizedAgents, t, tCoherence],
  );

  const membersHref = `/${lang}/dho/${spaceSlug}/members`;

  const modules = useMemo(() => {
    const defined = [
      {
        key: 'individuals' as const,
        label: t('navigation.individuals'),
        members: individuals,
        emptyLabel: t('navigation.noIndividuals'),
        overflowHref: membersHref,
      },
      {
        key: 'memberSpaces' as const,
        label: t('navigation.memberSpaces'),
        members: memberSpaces,
        emptyLabel: t('navigation.noMemberSpaces'),
      },
      {
        key: 'agents' as const,
        label: t('navigation.agents'),
        members: agents,
        emptyLabel: t('navigation.noAgents'),
      },
    ];
    return defined.filter((module) => {
      if (module.members.length > 0) return true;
      // People and member spaces can still be loading. Agents are local and
      // empty means there is nothing to show.
      return module.key !== 'agents' && isLoading;
    });
  }, [agents, individuals, isLoading, memberSpaces, membersHref, t]);

  return (
    <div
      className={`${MEMBERSHIP_ROW_CLASS} ${
        MEMBERSHIP_GRID_COLUMNS[modules.length] ?? MEMBERSHIP_GRID_COLUMNS[0]
      }`}
      role={isLoading ? 'status' : undefined}
      aria-live={isLoading ? 'polite' : undefined}
    >
      <div className="flex min-w-0 items-center justify-between gap-3 md:contents">
        {spaceTitle ? (
          <p
            className="craft-page-title min-w-0 flex-1 truncate text-4 font-medium md:col-start-1 md:row-span-2 md:row-start-1 md:max-w-56 md:flex-none md:self-center md:pe-4"
            title={spaceTitle}
          >
            {spaceTitle}
          </p>
        ) : null}
        {trailing ? (
          <div
            className={`flex w-max shrink-0 items-center gap-1 md:row-span-2 md:row-start-1 md:self-center ${
              TRAILING_COLUMN_START[modules.length] ?? TRAILING_COLUMN_START[0]
            }`}
          >
            {trailing}
          </div>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-3 md:contents">
        {modules.map((module, index) => {
          const columnClass = `${membershipColumnClass(
            index,
            modules.length,
          )} ${MODULE_COLUMN_START[index]}`;
          const showLoading =
            isLoading && module.key !== 'agents' && module.members.length === 0;

          return (
            <div
              key={module.key}
              className="flex min-w-0 flex-col gap-1.5 md:contents"
            >
              <p
                className={`${columnClass} text-1 font-medium uppercase tracking-wide text-muted-foreground md:row-start-1 md:self-baseline`}
              >
                {module.label}
              </p>
              <div className={`${columnClass} md:row-start-2 md:pt-1.5`}>
                {showLoading ? (
                  <p className="craft-meta">{t('navigation.loading')}</p>
                ) : (
                  <MembershipStack
                    members={module.members}
                    emptyLabel={module.emptyLabel}
                    overflowHref={
                      'overflowHref' in module ? module.overflowHref : undefined
                    }
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
      {notice ? (
        <p className="text-1 text-error-11 md:col-span-full" role="alert">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
