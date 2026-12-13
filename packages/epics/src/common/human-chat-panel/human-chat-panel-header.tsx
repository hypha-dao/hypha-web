'use client';

import { useState, type ComponentType, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Circle,
  Globe,
  Globe2,
  MessagesSquare,
  PanelRightClose,
  Settings,
  Target,
} from 'lucide-react';
import {
  CountBadge,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  useSidebar,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { OptimizedAvatarImage } from '../optimized-avatar-image';
import {
  signalPageSlugFromPath,
  skipNextSignalArrivalOpen,
} from '../signal-page-slug';
import {
  chatLocationSignalSlug,
  useOptionalChatPanelInputs,
} from '../chat-panel-inputs';

function isSamePage(currentSignalSlug: string | null, href: string): boolean {
  const slug = signalPageSlugFromPath(href.split(/[?#]/)[0]);
  return !!slug && currentSignalSlug === slug;
}

type RoomChoiceIcon = ComponentType<{
  className?: string;
  strokeWidth?: number;
  'aria-hidden'?: boolean;
}>;

const ROOM_CHOICE_ICONS: Record<string, RoomChoiceIcon> = {
  messages: MessagesSquare,
  space: Circle,
  ecosystem: Target,
  public: Globe,
};

type RoomChoiceOption = {
  value: string;
  label: string;
  /** Unread message count for this channel. */
  unreadCount?: number;
  unreadCountIsCapped?: boolean;
  /** Rounded logo for this channel (space / ecosystem). Falls back to the outline icon. */
  iconSrc?: string | null;
};

function RoomChoiceGlyph({
  iconSrc,
  Icon,
}: {
  iconSrc?: string | null;
  Icon?: RoomChoiceIcon;
}) {
  const [failed, setFailed] = useState(false);
  const src = iconSrc?.trim();
  if (src && !failed) {
    return (
      <OptimizedAvatarImage
        src={src}
        alt=""
        pixelSize={20}
        className="h-5 w-5 rounded-full object-cover"
        onError={() => setFailed(true)}
      />
    );
  }
  if (Icon) {
    return <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden />;
  }
  return null;
}

type HumanChatPanelHeaderProps = {
  title?: string;
  description?: string;
  onBack?: () => void;
  /** Controls after the sidebar/back control (e.g. mention inbox bell). Same row height as other header buttons. */
  trailingStart?: ReactNode;
  /**
   * Opens notification preferences (right of the mention bell in the top row).
   * Same target as the former settings control on the tab row.
   */
  notificationSettingsHref?: string | null;
  /** One room name, in the same box as the space and ecosystem choice. */
  mark?: string;
  /**
   * @deprecated Prefer `title` + `channelIcon` (Network used this for a
   * hard-coded earth glyph). Kept so older callers still compile.
   */
  iconTitle?: string;
  /** Sits before the title — e.g. peer avatar on a direct chat. */
  titleStart?: ReactNode;
  /**
   * Makes `titleStart` a link to the item the thread belongs to (signal,
   * quest, proposal, deal, Compass section), with the same corner arrow as the
   * Messages rows. Room chats pass none.
   */
  titleLink?: { href: string; label: string };
  /**
   * Trailing channel-type mark after the title (Messages: earth / radio /
   * proposal / ecosystem / space). Label truncates with … when long.
   */
  channelIcon?: RoomChoiceIcon;
  /** Aria + tooltip for `channelIcon` (defaults to the title). */
  channelIconLabel?: string;
  /** Extra header actions (group rename/archive). Same 36px control row. */
  trailingEnd?: ReactNode;
  /** Two rooms that sit side by side, such as a space and its ecosystem. */
  roomChoice?: {
    value: string;
    options: RoomChoiceOption[];
    ariaLabel: string;
    onChange: (next: string) => void;
  };
};

export function HumanChatPanelHeader({
  title,
  description,
  onBack,
  trailingStart,
  notificationSettingsHref,
  mark,
  iconTitle,
  titleStart,
  titleLink,
  channelIcon,
  channelIconLabel,
  trailingEnd,
  roomChoice,
}: HumanChatPanelHeaderProps) {
  const { setOpen, setOpenMobile, isMobile } = useSidebar();
  const router = useRouter();
  const pathname = usePathname();
  // Inside the chat panel, the page around it says where it is and how to
  // follow a link. Elsewhere (the Context tab discussion) the address does.
  const panelInputs = useOptionalChatPanelInputs();
  const currentSignalSlug = panelInputs
    ? chatLocationSignalSlug(panelInputs.location)
    : signalPageSlugFromPath(pathname);
  const navigate =
    panelInputs?.routes.navigate ?? ((href: string) => router.push(href));
  const t = useTranslations('HumanChatPanel');

  const ChannelGlyph = channelIcon ?? (iconTitle ? Globe2 : undefined);
  const glyphLabel = channelIconLabel?.trim() || iconTitle?.trim() || undefined;
  const displayTitle = (title ?? iconTitle)?.trim() || t('title');
  const displayDescription = description;

  return (
    <div className="flex h-[var(--menu-top-height,70px)] min-w-0 items-center gap-2 border-b border-border/70 bg-page-background px-3 dark:bg-background-2">
      <div className="flex shrink-0 items-center gap-0.5">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="flex h-[36px] w-[36px] items-center justify-center rounded-none text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
            aria-label={t('backToSpaceChat')}
          >
            <ArrowLeft className="craft-icon" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              // Keep both desktop/sidebar and mobile/sheet states in sync.
              setOpen(false);
              setOpenMobile(false);
            }}
            className="flex h-[36px] w-[36px] items-center justify-center rounded-none text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
            title={t('hidePanel')}
            aria-label={t('closePanel')}
          >
            <PanelRightClose className="craft-icon" />
          </button>
        )}
        {trailingStart}
        {notificationSettingsHref ? (
          <button
            type="button"
            onClick={() => {
              // Close chat panel first so settings overlay is not hidden behind it.
              setOpen(false);
              setOpenMobile(false);
              navigate(notificationSettingsHref);
            }}
            className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-none text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
            aria-label={t('mentionInboxNotificationSettings')}
            title={t('mentionInboxNotificationSettings')}
          >
            <Settings className="craft-icon" aria-hidden />
          </button>
        ) : null}
        {trailingEnd}
      </div>
      <div className="flex min-w-0 flex-1 items-center justify-end gap-2 overflow-hidden">
        {mark && !roomChoice ? (
          <span
            className="inline-flex shrink-0 border border-foreground bg-foreground px-3 py-1 text-1 text-background"
            data-testid="chat-panel-archived-badge"
          >
            {mark}
          </span>
        ) : null}
        {roomChoice ? (
          <>
            {titleStart ? (
              <div className="flex h-[36px] w-[36px] shrink-0 items-center justify-center overflow-hidden">
                {titleStart}
              </div>
            ) : null}
            <TooltipProvider delayDuration={200}>
              <div
                role="group"
                aria-label={roomChoice.ariaLabel}
                className="inline-flex h-[36px] shrink-0 border border-foreground"
              >
                {roomChoice.options.map((option) => {
                  const selected = roomChoice.value === option.value;
                  const Icon = ROOM_CHOICE_ICONS[option.value];
                  const unread = option.unreadCount ?? 0;
                  const unreadLabel =
                    unread > 0
                      ? option.unreadCountIsCapped || unread >= 100
                        ? t('channelUnreadCappedAria', {
                            channel: option.label,
                          })
                        : t('channelUnreadAria', {
                            channel: option.label,
                            count: unread,
                          })
                      : option.label;
                  return (
                    <Tooltip key={option.value}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-pressed={selected}
                          aria-label={unreadLabel}
                          onClick={() => roomChoice.onChange(option.value)}
                          className={cn(
                            'relative inline-flex h-full w-[36px] items-center justify-center',
                            selected
                              ? 'bg-foreground text-background'
                              : 'bg-background text-foreground',
                          )}
                        >
                          {option.iconSrc?.trim() || Icon ? (
                            <RoomChoiceGlyph
                              iconSrc={option.iconSrc}
                              Icon={Icon}
                            />
                          ) : (
                            <span className="px-2 text-1">{option.label}</span>
                          )}
                          {unread > 0 ? (
                            <CountBadge
                              count={unread}
                              capped={option.unreadCountIsCapped}
                              size="sm"
                              className="absolute -right-1 -top-1 z-10"
                            />
                          ) : null}
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">
                        {option.label}
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            </TooltipProvider>
          </>
        ) : displayTitle || titleStart || ChannelGlyph ? (
          <div className="flex min-w-0 flex-1 items-center justify-end gap-2 overflow-hidden">
            {titleStart ? (
              <div className="relative flex h-[36px] w-[36px] shrink-0 items-center justify-center overflow-hidden">
                {titleStart}
                {titleLink ? (
                  <>
                    <span className="pointer-events-none absolute top-0 right-0 grid size-3.5 place-items-center rounded-bl-md bg-background text-foreground">
                      <ArrowUpRight
                        className="size-2.5"
                        strokeWidth={1.75}
                        aria-hidden
                      />
                    </span>
                    <Link
                      href={titleLink.href}
                      scroll={false}
                      aria-label={titleLink.label}
                      title={titleLink.label}
                      // The page behind may already be the target, and on a
                      // phone the panel covers it: close the panel so the tap
                      // always shows the item.
                      onClick={() => {
                        if (!isMobile) return;
                        // Already on that page: nothing will arrive, so leave no note.
                        if (!isSamePage(currentSignalSlug, titleLink.href)) {
                          skipNextSignalArrivalOpen(titleLink.href);
                        }
                        // The sheet shows while either flag is set.
                        setOpen(false);
                        setOpenMobile(false);
                      }}
                      className="absolute inset-0 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                    />
                  </>
                ) : null}
              </div>
            ) : null}
            {displayTitle ? (
              <div className="flex min-w-0 flex-col items-end justify-center gap-0 overflow-hidden">
                <span
                  className="w-full truncate text-right text-sm leading-5 font-medium text-foreground"
                  title={displayTitle}
                >
                  {displayTitle}
                </span>
                {displayDescription ? (
                  <p
                    className="w-full truncate text-right text-[10px] leading-3 text-muted-foreground"
                    title={displayDescription}
                  >
                    {displayDescription}
                  </p>
                ) : null}
              </div>
            ) : displayDescription ? (
              <p className="min-w-0 truncate text-right text-[10px] leading-3 text-muted-foreground">
                {displayDescription}
              </p>
            ) : null}
            {ChannelGlyph ? (
              <TooltipProvider delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      className="inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center border border-foreground bg-foreground text-background"
                      aria-label={glyphLabel || displayTitle}
                    >
                      <ChannelGlyph
                        className="h-4 w-4"
                        strokeWidth={1.5}
                        aria-hidden
                      />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {glyphLabel || displayTitle}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            ) : null}
          </div>
        ) : displayDescription ? (
          <p className="min-w-0 flex-1 truncate text-right text-[10px] leading-3 text-muted-foreground">
            {displayDescription}
          </p>
        ) : null}
      </div>
    </div>
  );
}
