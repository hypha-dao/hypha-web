'use client';

import React from 'react';
import { X } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import {
  applyPendingSignalUpvotes,
  signalVoteSummaryCaughtUp,
  resolveSignalVoteAction,
  signalUpvoteCellMeasure,
  useCoherenceUpvoteMutations,
  useJwt,
  useMySignalVotingPower,
  type CoherenceUpvoteSummary,
  type SignalSort,
  type SignalUpvoteSummaryState,
  type SignalVoteDirection,
  type SignalVotingMode,
} from '@hypha-platform/core/client';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  Button,
  PopoverContent,
  Separator,
  Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
  Slider,
  useIsMobile,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useSpaceAccentPortalStyles } from '../../spaces/components/space-accent-portal-context';
import {
  formatVotingPowerCompact,
  formatVotingPowerExact,
} from '../utils/format-voting-power';
import { SignalUpvoteCellChrome } from './signal-upvote-cell';
import { isArchivedSignalVoteError } from '../lib/signal-upvote-errors';
import type { SignalVotingModeStatus } from '../hooks/use-signal-voting-mode';
import {
  SignalAllocationVoters,
  SignalVoteRoster,
  SignalVoteTotals,
  useSignalSpaceSlug,
} from './signal-vote-summary';

const MEMBERSHIP_ERROR_PATTERN = /space member or delegate/i;

export { isArchivedSignalVoteError };

const EMPTY_SUMMARY: CoherenceUpvoteSummary = {
  totalVotingPower: '0',
  upvoteCount: 0,
  downvoteCount: 0,
  upVotingPower: '0',
  downVotingPower: '0',
  netVoteCount: 0,
  tokenDecimals: 0,
  voters: [],
  myUpvote: null,
};

function myUpvotePercent(summary: CoherenceUpvoteSummary): number {
  const myUpvote = summary.myUpvote;
  if (!myUpvote) return 100;
  try {
    const max = BigInt(myUpvote.maxVotingPower);
    if (max <= 0n) return 100;
    const percent = Number((BigInt(myUpvote.votingPower) * 100n) / max);
    return Math.min(100, Math.max(1, percent));
  } catch {
    return 100;
  }
}

function allocationAmount(
  maxRaw: string | null | undefined,
  tokenDecimals: number,
  percent: number,
  locale: string,
): string | null {
  if (!maxRaw) return null;
  try {
    const units = BigInt(maxRaw);
    if (units <= 0n) return null;
    const share = (units * BigInt(percent)) / 100n;
    return formatVotingPowerCompact(share.toString(), tokenDecimals, locale);
  } catch {
    return null;
  }
}

export {
  SignalUpvoteCellChrome,
  SignalUpvoteTriangle,
} from './signal-upvote-cell';

type SignalUpvoteButtonProps = {
  slug?: string | null;
  /** Space whose signal lists should show this vote without a reload. */
  spaceSlug?: string | null;
  upvotes?: CoherenceUpvoteSummary;
  /** `null` while the space's voting method is loading; voting stays closed. */
  votingMode: SignalVotingMode | null;
  /**
   * `error` offers a retry; `unavailable` means the space has no on-chain
   * voting, so the panel explains that instead of waiting forever.
   */
  votingModeStatus?: SignalVotingModeStatus;
  onRetryVotingMode?: () => void;
  /** Signed in, but not a member or delegate of the signal's space. */
  isNonMember?: boolean;
  /** Membership is still resolving; voting waits rather than risk a rejection. */
  isMembershipPending?: boolean;
  refresh?: () => Promise<unknown>;
  disabled?: boolean;
  /** Archived signals stay visible, but voting is closed. */
  archived?: boolean;
  /**
   * Kept so list and detail share one control. Layout does not change with it.
   * Top by voters shows the net voter count. Top by voting power shows voice.
   * With no sort, a token space shows voice and one member, one vote shows
   * the headcount. The list time window does not change the figure.
   */
  variant?: 'feed' | 'page';
  sort?: SignalSort;
  /**
   * `ready` is a settled list, including a cached one. A missing summary is
   * then zero. `loading` keeps the ellipsis. `error` must not display as zero.
   */
  summaryState?: SignalUpvoteSummaryState;
  /** List rows stack the arrows. Detail and cards keep the horizontal row. */
  layout?: 'row' | 'stack';
  className?: string;
};

/**
 * Up and down on one pill. The number is the net. In a token-voting space,
 * an arrow opens a slider for that direction; confirming casts the partial
 * allocation. One member, one vote toggles on the arrow. The number opens
 * the up/down breakdown.
 */
export function SignalUpvoteButton({
  slug,
  spaceSlug,
  upvotes,
  votingMode,
  votingModeStatus = 'loading',
  onRetryVotingMode,
  isNonMember = false,
  isMembershipPending = false,
  refresh,
  disabled = false,
  archived = false,
  variant = 'feed',
  sort = 'new',
  summaryState = 'ready',
  layout = 'row',
  className,
}: SignalUpvoteButtonProps) {
  const t = useTranslations('SignalCard');
  const tCommon = useTranslations('Common');
  const isPhone = useIsMobile() === true;
  const locale = useLocale();
  const format = useFormatter();
  const { jwt } = useJwt();
  // `useJwt` keeps the last token after sign-out; only a live session may vote.
  const { isAuthenticated } = useAuthentication();
  const resolvedSpaceSlug = useSignalSpaceSlug(spaceSlug);
  const { votingPower: myVotingPower } = useMySignalVotingPower({
    spaceSlug: votingMode === 'token' ? resolvedSpaceSlug : null,
    authToken: jwt,
  });
  const spaceAccentPortalStyle = useSpaceAccentPortalStyles();
  const { upvote, removeUpvote, isUpvoting, isRemovingUpvote } =
    useCoherenceUpvoteMutations(jwt);

  const [localSummary, setLocalSummary] =
    React.useState<CoherenceUpvoteSummary | null>(null);
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [rejectedAsNonMember, setRejectedAsNonMember] = React.useState(false);

  React.useEffect(() => {
    setLocalSummary((current) => {
      if (!current) return null;
      // A list refresh that still has the previous total must not snap the
      // figure back. Drop the local vote once that list has caught up.
      return signalVoteSummaryCaughtUp(upvotes, current) ? null : current;
    });
  }, [upvotes]);

  // A server rejection only holds for the membership it was judged against.
  React.useEffect(() => {
    setRejectedAsNonMember(false);
  }, [isNonMember, isMembershipPending, jwt, slug]);

  const summary = localSummary ?? upvotes ?? EMPTY_SUMMARY;
  const direction: SignalVoteDirection | null = summary.myUpvote
    ? summary.myUpvote.direction === 'down'
      ? 'down'
      : 'up'
    : null;
  const hasVoted = direction != null;
  const isMutating = isUpvoting || isRemovingUpvote;
  const isVotingModeResolved = votingMode != null;
  const showVotingModeError =
    !isVotingModeResolved && votingModeStatus === 'error';
  const showVotingUnavailable =
    !isVotingModeResolved && votingModeStatus === 'unavailable';
  const canOpen =
    archived ||
    isVotingModeResolved ||
    showVotingModeError ||
    showVotingUnavailable;
  const isBlockedNonMember =
    Boolean(jwt) && (isNonMember || rejectedAsNonMember);
  const canVote =
    Boolean(slug?.trim()) &&
    Boolean(jwt) &&
    isAuthenticated &&
    !archived &&
    !disabled &&
    !isBlockedNonMember &&
    !isMembershipPending &&
    isVotingModeResolved;
  const isOneMemberOneVote = votingMode === 'one-member-one-vote';
  const [percent, setPercent] = React.useState(() => myUpvotePercent(summary));

  const totalLabel = isOneMemberOneVote
    ? format.number(summary.netVoteCount)
    : formatVotingPowerCompact(
        summary.totalVotingPower,
        summary.tokenDecimals,
        locale,
      );

  const applyResult = React.useCallback(
    async (next: CoherenceUpvoteSummary) => {
      setLocalSummary(next);
      setPercent(myUpvotePercent(next));
      const signalSlug = slug?.trim();
      if (resolvedSpaceSlug && signalSlug) {
        applyPendingSignalUpvotes(resolvedSpaceSlug, signalSlug, next);
      }
      try {
        await refresh?.();
      } catch {
        // The feed cache already has this vote. A refetch is best-effort.
      }
    },
    [refresh, resolvedSpaceSlug, slug],
  );

  const run = React.useCallback(
    async (action: () => Promise<CoherenceUpvoteSummary | undefined>) => {
      if (!canVote || isMutating) return false;
      setError(null);
      try {
        const next = await action();
        if (next) {
          await applyResult(next);
          return true;
        }
        return false;
      } catch (err) {
        console.warn('Could not update signal upvote:', err);
        if (
          err instanceof Error &&
          MEMBERSHIP_ERROR_PATTERN.test(err.message)
        ) {
          setRejectedAsNonMember(true);
          return false;
        }
        if (isArchivedSignalVoteError(err)) {
          setError(t('upvoteArchived'));
          return false;
        }
        setError(t('upvoteFailed'));
        return false;
      }
    },
    [applyResult, canVote, isMutating, t],
  );

  const trimmedSlug = slug?.trim() ?? '';
  const allocatesPower = votingMode != null && !isOneMemberOneVote;
  const [allocationDirection, setAllocationDirection] =
    React.useState<SignalVoteDirection | null>(null);
  const allocationOpenerRef = React.useRef<HTMLElement | null>(null);
  const handleDirection = (clicked: SignalVoteDirection) =>
    run(() => {
      const action = resolveSignalVoteAction(direction, clicked);
      if (action === 'remove') return removeUpvote({ slug: trimmedSlug });
      return upvote({
        slug: trimmedSlug,
        direction: action,
      });
    });
  const openAllocation = (clicked: SignalVoteDirection) => {
    const opener = document.activeElement;
    allocationOpenerRef.current = opener instanceof HTMLElement ? opener : null;
    setOpen(false);
    setError(null);
    setPercent(direction === clicked ? myUpvotePercent(summary) : 100);
    setAllocationDirection((current) => (current === clicked ? null : clicked));
  };
  const handleArrow = (clicked: SignalVoteDirection) => {
    if (allocatesPower) {
      openAllocation(clicked);
      return;
    }
    void handleDirection(clicked);
  };
  const handleConfirmAllocation = () => {
    if (!allocationDirection) return;
    const clicked = allocationDirection;
    void run(() =>
      upvote({
        slug: trimmedSlug,
        direction: clicked,
        votingPowerPercent: percent,
      }),
    ).then((ok) => {
      if (ok) setAllocationDirection(null);
    });
  };
  const handleRemove = () =>
    void run(() => removeUpvote({ slug: trimmedSlug })).then((ok) => {
      if (ok) {
        setOpen(false);
        setAllocationDirection(null);
      }
    });

  const stopPropagation = React.useCallback(
    (event: React.SyntheticEvent) => event.stopPropagation(),
    [],
  );

  const cellMeasure = signalUpvoteCellMeasure({
    sort,
    upvotes: localSummary ?? upvotes ?? null,
    summaryState,
    votingMode,
  });
  const figureLabel =
    cellMeasure.kind === 'loading'
      ? '…'
      : cellMeasure.kind === 'error'
      ? '—'
      : cellMeasure.kind === 'count'
      ? format.number(cellMeasure.count)
      : formatVotingPowerCompact(
          cellMeasure.raw,
          cellMeasure.tokenDecimals,
          locale,
        );
  const exactLabel =
    cellMeasure.kind === 'power'
      ? formatVotingPowerExact(
          cellMeasure.raw,
          cellMeasure.tokenDecimals,
          locale,
        )
      : cellMeasure.kind === 'count'
      ? format.number(cellMeasure.count)
      : figureLabel;
  const upLabel = allocatesPower
    ? direction === 'up'
      ? t('updateVote')
      : t('upvote')
    : direction === 'up'
    ? t('removeUpvote')
    : t('upvote');
  const downLabel = allocatesPower
    ? direction === 'down'
      ? t('updateVote')
      : t('downvote')
    : direction === 'down'
    ? t('removeDownvote')
    : t('downvote');
  const chosenAmount = allocationAmount(
    myVotingPower?.votingPower ?? summary.myUpvote?.maxVotingPower,
    myVotingPower?.tokenDecimals ?? summary.tokenDecimals,
    percent,
    locale,
  );
  const allocationBody = (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <p
          className="m-0 text-[22px] font-light leading-none tracking-normal tabular-nums text-foreground"
          style={{ fontFamily: 'var(--font-family-heading)' }}
          data-testid="signal-vote-amount"
        >
          {chosenAmount ?? '—'}
        </p>
        <span
          className="shrink-0 text-[12px] tabular-nums text-muted-foreground"
          data-testid="signal-vote-share"
        >
          {percent}%
        </span>
      </div>
      <Slider
        min={1}
        max={100}
        step={1}
        value={[percent]}
        onValueChange={(value) => setPercent(value[0] ?? 100)}
        disabled={isMutating}
        aria-label={chosenAmount ?? t('votes')}
        data-testid="signal-vote-slider"
      />
      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          colorVariant="neutral"
          size="sm"
          className="!h-8 !min-h-0 !py-0"
          disabled={isMutating}
          data-testid="signal-vote-cancel"
          onClick={() => setAllocationDirection(null)}
        >
          {t('cancelVote')}
        </Button>
        <Button
          type="button"
          variant="default"
          colorVariant="neutral"
          size="sm"
          className="!h-8 !min-h-0 !bg-foreground !py-0 !text-background hover:!bg-foreground/90"
          disabled={isMutating}
          data-space-primary=""
          data-testid="signal-vote-confirm"
          onClick={handleConfirmAllocation}
        >
          {t('confirmVote')}
        </Button>
      </div>
      {hasVoted ? (
        <Button
          type="button"
          variant="ghost"
          colorVariant="neutral"
          size="sm"
          className={cn(
            '!h-auto !min-h-0 w-full leading-none text-muted-foreground hover:text-foreground',
            // Phones keep a tap target. The web popup uses the same gap as the
            // slider, so the label does not float between the actions and the list.
            isPhone ? '!py-2' : '!py-1 -my-1',
          )}
          disabled={isMutating}
          onClick={() => void handleRemove()}
        >
          {direction === 'down' ? t('removeDownvote') : t('removeUpvote')}
        </Button>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="border border-error-6 bg-error-2 px-3 py-2 text-1 text-error-11"
        >
          {error}
        </p>
      ) : null}
      <div className="border-t border-border/50 pt-3">
        <SignalAllocationVoters summary={summary} />
      </div>
    </div>
  );

  return (
    <div
      className={cn('inline-flex shrink-0 items-center', className)}
      onClick={stopPropagation}
      onKeyDown={stopPropagation}
    >
      <SignalUpvoteCellChrome
        layout={layout}
        figure={figureLabel}
        exactLabel={exactLabel}
        pressed={hasVoted}
        direction={direction}
        upLabel={upLabel}
        downLabel={downLabel}
        figureLabel={`${t('votes')} · ${exactLabel}`}
        voteDisabled={!canVote || isMutating}
        onVoteUp={() => handleArrow('up')}
        onVoteDown={() => handleArrow('down')}
        detailsOpen={open && canOpen}
        onDetailsOpenChange={(next) => {
          if (next && !canOpen) return;
          setOpen(next);
          if (next) {
            setAllocationDirection(null);
            setError(null);
          }
        }}
        allocationDirection={allocationDirection}
        onAllocationClose={() => setAllocationDirection(null)}
        allocates={allocatesPower}
        allocationPanel={
          allocatesPower && !isPhone ? (
            <PopoverContent
              align="start"
              side="bottom"
              sideOffset={6}
              collisionPadding={12}
              data-testid="signal-vote-allocation"
              className="w-[min(18rem,calc(100vw-2rem))] rounded-none border border-border/50 bg-background-2 p-3 shadow-none"
              style={spaceAccentPortalStyle}
              data-space-accent-scope
              onClick={stopPropagation}
            >
              {allocationBody}
            </PopoverContent>
          ) : undefined
        }
        aria-label={`${t('votes')} · ${exactLabel}`}
        aria-busy={!canOpen}
        data-upvote-variant={variant}
        data-upvote-measure={cellMeasure.kind}
        className={cn(
          (isMutating || !canOpen) && 'opacity-65',
          !canOpen && 'cursor-progress',
        )}
        detailsPanel={
          <PopoverContent
            align="start"
            side="bottom"
            collisionPadding={12}
            sideOffset={6}
            className="w-[min(18rem,calc(100vw-2rem))] rounded-none border border-border/80 bg-background-2 p-0 shadow-md"
            style={spaceAccentPortalStyle}
            data-space-accent-scope
            onClick={stopPropagation}
          >
            {archived ? (
              <p className="p-3 text-1 leading-relaxed text-muted-foreground">
                {t('upvoteArchived')}
              </p>
            ) : showVotingModeError ? (
              <div className="flex flex-col gap-3 p-3">
                <p
                  role="alert"
                  className="border border-error-6 bg-error-2 px-3 py-2 text-1 text-error-11"
                >
                  {t('votingModeLoadFailed')}
                </p>
                {onRetryVotingMode ? (
                  <Button
                    type="button"
                    variant="outline"
                    colorVariant="neutral"
                    size="sm"
                    className="w-full"
                    onClick={onRetryVotingMode}
                  >
                    {t('votingModeRetry')}
                  </Button>
                ) : null}
              </div>
            ) : showVotingUnavailable ? (
              <p className="p-3 text-1 leading-relaxed text-muted-foreground">
                {t('votingUnavailable')}
              </p>
            ) : (
              <div className="flex flex-col gap-3 p-3">
                <SignalVoteTotals
                  summary={summary}
                  totalLabel={totalLabel}
                  mode={isOneMemberOneVote ? 'count' : 'power'}
                />
                {isOneMemberOneVote ? (
                  <span className="-mt-2 text-1 text-muted-foreground">
                    {t('oneMemberOneVote')}
                  </span>
                ) : null}
                {!canVote ? (
                  <p className="text-1 leading-relaxed text-muted-foreground">
                    {isBlockedNonMember
                      ? t('upvoteMembersOnly')
                      : jwt && isMembershipPending
                      ? t('upvoteCheckingMembership')
                      : t('signInToUpvote')}
                  </p>
                ) : null}
                {error ? (
                  <p
                    role="alert"
                    className="border border-error-6 bg-error-2 px-3 py-2 text-1 text-error-11"
                  >
                    {error}
                  </p>
                ) : null}
                <Separator className="bg-border/70" />
                <SignalVoteRoster
                  summary={summary}
                  mode={isOneMemberOneVote ? 'count' : 'power'}
                  className="-mt-1"
                />
              </div>
            )}
          </PopoverContent>
        }
      />
      {allocatesPower && isPhone ? (
        <Sheet
          open={allocationDirection != null}
          onOpenChange={(next) => {
            if (!next) setAllocationDirection(null);
          }}
        >
          <SheetContent
            side="bottom"
            showClose={false}
            aria-describedby={undefined}
            data-testid="signal-vote-allocation"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const opener = allocationOpenerRef.current;
              if (opener?.isConnected) opener.focus();
            }}
            style={spaceAccentPortalStyle}
            data-space-accent-scope
            onClick={stopPropagation}
            className="inset-x-0 bottom-0 flex max-h-[min(90dvh,40rem)] w-full flex-col gap-0 rounded-t-2xl border-x-0 border-b-0 border-t border-border bg-background-2 p-0 font-sans text-foreground shadow-none pb-[env(safe-area-inset-bottom,0px)]"
          >
            <div className="relative flex h-11 shrink-0 items-center justify-center">
              <span className="h-1 w-10 rounded-full bg-border" aria-hidden />
              <SheetClose className="absolute right-3 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
                <X className="size-4" />
                <span className="sr-only">{tCommon('close')}</span>
              </SheetClose>
            </div>
            <SheetTitle className="sr-only">{t('votes')}</SheetTitle>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
              {allocationBody}
            </div>
          </SheetContent>
        </Sheet>
      ) : null}
    </div>
  );
}
