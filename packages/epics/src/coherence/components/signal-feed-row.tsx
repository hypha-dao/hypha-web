'use client';

import React from 'react';
import Link from 'next/link';
import { MessageSquare } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import type {
  Coherence,
  SignalSort,
  SignalUpvoteSummaryState,
  SignalVotingMode,
} from '@hypha-platform/core/client';
import { cn, stripDescription, stripMarkdown } from '@hypha-platform/ui-utils';
import { SignalDomainControl } from './signal-domain';
import { SignalTypeBadge } from './signal-type-badge';
import { SignalUpvoteButton } from './signal-upvote-button';
import { ActionGate } from '../../common/action-capabilities';
import { SignalMediaChips } from './signal-media-chips';
import { countSignalMedia, signalListImage } from '../utils/signal-media';
import type { SignalRoomActivity } from '../hooks/use-signal-room-activity';
import { signalDiscussionCount } from '../utils/signal-room-replies';
import type { SignalVotingModeStatus } from '../hooks/use-signal-voting-mode';
import { useSignalCreatorMeta } from '../hooks/use-signal-creator-meta';

export function signalOneLiner(description?: string | null): string {
  const source = (description ?? '')
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, '$1')
    .replace(/<[^>]+>/g, ' ');
  // Unescape TipTap `\~` / `\_` / `\[` / … before stripMarkdown. Otherwise
  // paired `\~` across @mentions is treated as strikethrough and leaves
  // `@\Name` (DB stores `@\~Bart Elbertse @\~Roderick …`).
  return (
    stripMarkdown(stripDescription(source), {
      orderedListMarkers: false,
      unorderedListMarkers: false,
    })
      // Lone `@\~Name` becomes `@~Name` after unescape; drop the leftover ~.
      .replace(/@~/g, '@')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** "Oct 12", with the year once it is not the current one. */
export function useSignalShortDate() {
  const format = useFormatter();
  return React.useCallback(
    (value: Date | string | null | undefined) => {
      if (!value) return null;
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return null;
      const sameYear = date.getFullYear() === new Date().getFullYear();
      return format.dateTime(date, {
        month: 'short',
        day: 'numeric',
        ...(sameYear ? {} : { year: 'numeric' }),
      });
    },
    [format],
  );
}

export type SignalFeedItemProps = {
  signal: Coherence;
  spaceSlug: string;
  href: string;
  votingMode: SignalVotingMode | null;
  votingModeStatus?: SignalVotingModeStatus;
  onRetryVotingMode?: () => void;
  isNonMember?: boolean;
  isMembershipPending?: boolean;
  activity?: SignalRoomActivity;
  refresh?: () => Promise<unknown>;
  sort: SignalSort;
  summaryState?: SignalUpvoteSummaryState;
  canEditDomain?: boolean;
  /** Space banner. Shown when the signal has no safe photo of its own. */
  spaceBanner?: string | null;
};

export function SignalFeedRow({
  signal,
  spaceSlug,
  href,
  votingMode,
  votingModeStatus,
  onRetryVotingMode,
  isNonMember,
  isMembershipPending,
  activity,
  refresh,
  sort,
  summaryState,
  canEditDomain = false,
  spaceBanner,
}: SignalFeedItemProps) {
  const t = useTranslations('CoherenceTab');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const shortDate = useSignalShortDate();

  const about = React.useMemo(
    () => signalOneLiner(signal.description),
    [signal.description],
  );
  const media = React.useMemo(() => countSignalMedia(signal), [signal]);
  const created = shortDate(signal.createdAt);
  const comments = signalDiscussionCount(signal.messages, activity);
  const image = signalListImage(signal, spaceBanner);
  const { creatorDisplayName } = useSignalCreatorMeta({
    creatorId: signal.creatorId,
    createdAt: signal.createdAt,
    description: signal.description,
    title: signal.title,
    tags: signal.tags,
    origin: signal.origin,
  });
  const lastReply =
    activity?.lastReplyAt != null
      ? t('signalLastReply', {
          time: format.relativeTime(new Date(activity.lastReplyAt), now),
        })
      : activity?.reachesRoomStart
      ? t('signalNoReplies')
      : null;

  return (
    <article
      data-testid="signal-card"
      data-signal-slug={signal.slug ?? undefined}
      data-signal-layout="list"
      className="@container craft-card-interactive relative flex flex-col gap-2 px-3.5 py-3.5"
    >
      {/* Full card width — keeps long domain names off the title column. */}
      <div className="relative z-10 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <SignalTypeBadge type={signal.type} />
        <SignalDomainControl
          spaceSlug={spaceSlug}
          signalSlug={signal.slug}
          board={signal.board}
          editable={canEditDomain}
          refresh={refresh}
          className="min-w-0 max-w-full basis-[min(100%,16rem)]"
        />
        {creatorDisplayName || created ? (
          <span className="inline-flex min-w-0 max-w-full items-center gap-x-1.5 text-[12px] text-muted-foreground">
            {creatorDisplayName ? (
              <span className="truncate">{creatorDisplayName}</span>
            ) : null}
            {creatorDisplayName && created ? <span aria-hidden>·</span> : null}
            {created ? <span className="shrink-0">{created}</span> : null}
          </span>
        ) : null}
      </div>

      {/*
        Compact Reddit-style row: slim vote column beside title/snippet,
        small thumb aligned to the title — not a tall image that stretches
        the row past the text.
      */}
      <div className="flex min-w-0 items-start gap-2.5 md:gap-3.5">
        <div className="relative z-10 w-16 shrink-0 pt-0.5">
          <ActionGate kind="upvote" fullAppPath="" label={null}>
            <SignalUpvoteButton
              slug={signal.slug}
              spaceSlug={spaceSlug}
              upvotes={signal.upvotes}
              votingMode={votingMode}
              votingModeStatus={votingModeStatus}
              onRetryVotingMode={onRetryVotingMode}
              isNonMember={isNonMember}
              isMembershipPending={isMembershipPending}
              refresh={refresh}
              archived={signal.archived}
              sort={sort}
              summaryState={summaryState}
              layout="stack"
              className="relative z-10 w-full"
            />
          </ActionGate>
        </div>
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h3 className="m-0 line-clamp-2 text-[16px] font-medium leading-snug tracking-[-0.01em] text-foreground md:text-[17px]">
              <Link
                href={href}
                className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
              >
                {signal.title}
              </Link>
            </h3>
            {about ? (
              <p className="mb-0 line-clamp-2 text-1 leading-relaxed text-muted-foreground">
                {about}
              </p>
            ) : null}
            <div
              data-testid="signal-card-meta"
              className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-muted-foreground"
            >
              {lastReply ? (
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <MessageSquare
                    className="craft-icon-sm shrink-0"
                    aria-hidden
                  />
                  <span className="truncate">{lastReply}</span>
                </span>
              ) : null}
              <span className={cn('shrink-0 tabular-nums')}>
                {t('signalCommentsCount', { count: comments })}
              </span>
              <SignalMediaChips counts={media} />
            </div>
          </div>
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={image}
              alt=""
              data-testid="signal-card-image"
              className="mt-0.5 h-14 w-14 shrink-0 object-cover md:h-16 md:w-16"
            />
          ) : null}
        </div>
      </div>
    </article>
  );
}
