'use client';

import { useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Radio, Sparkles } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { useFindCoherences, useSpaceBySlug } from '@hypha-platform/core/client';
import { SidebarProvider } from '@hypha-platform/ui';
import { cn, stripDescription } from '@hypha-platform/ui-utils';

import { ActionGate } from '../../common/action-capabilities';
import { useBootHold } from '../../common/use-boot-hold';
import { useHumanChatPanel } from '../../common/human-chat-panel-context';
import { OptimizedAvatarImage } from '../../common/optimized-avatar-image';
import {
  fillSpaceNounTemplate,
  useSpaceNoun,
} from '../../spaces/hooks/use-space-noun';
import { resolveSpaceDisplayLogoUrl } from '../../spaces/utils/resolve-space-display-logo-url';
import { useSignalSpaceMembership } from '../hooks/use-is-signal-space-non-member';
import {
  signalVotingSpaceId,
  useSignalVotingMode,
} from '../hooks/use-signal-voting-mode';
import { signalDetailPath } from '../lib/signal-detail-path';
import { signalListImage } from '../utils/signal-media';
import { SignalUpvoteButton } from './signal-upvote-button';
import {
  SPACE_OVERVIEW_ASK_PROVIDER_CLASS,
  SPACE_OVERVIEW_ASK_PROVIDER_STYLE,
  SPACE_OVERVIEW_ASK_SECTION_CLASS,
} from './space-overview-ask-chrome';

const EYEBROW =
  'flex min-w-0 max-w-full items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground';
const TITLE = 'craft-page-title min-w-0 text-6 font-medium';
const CARD_WIDTH =
  'w-[min(22rem,calc((100%-2rem)/2.2))] max-md:w-[78%] min-w-[14rem]';
const CARD_IMAGE = 'mb-2.5 aspect-[16/9] w-full object-cover';
const ARROW =
  'box-border grid h-[36px] w-[36px] min-h-[36px] min-w-[36px] shrink-0 place-items-center border border-border bg-transparent p-0 text-foreground transition-colors hover:bg-foreground/5';

/** Enough cards to fill the opening strip. One page, then stop. */
const OPENING_SIGNAL_PAGE = 12;
/** A hung signal read must not pin the splash for the rest of the visit. */
const OPENING_HOLD_MS = 20_000;

const AiLeftPanel = dynamic(
  () => import('../../common/ai-left-panel').then((mod) => mod.AiLeftPanel),
  {
    ssr: false,
    loading: () => <div className="min-h-[24rem]" aria-hidden />,
  },
);

const SPACE_ASK_ARTICLES = new Set([
  'a',
  'an',
  'the',
  'le',
  'la',
  'les',
  'el',
  'los',
  'las',
  'o',
  'os',
  'as',
  'de',
  'het',
  'een',
]);

function spaceAskShortName(title: string | null | undefined): string {
  const words = (title ?? '').trim().split(/\s+/).filter(Boolean);
  const first = words[0];
  if (!first) return '';
  const second = words[1];
  if (second && SPACE_ASK_ARTICLES.has(first.toLowerCase())) return second;
  return first;
}

function plainText(value: string) {
  return stripDescription(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The two sections from the space-board home: a horizontal signal strip,
 * then the space guide on the page. The rest of the overview uses the same
 * eyebrow and title.
 */
export function SpaceOverviewLead({
  spaceSlug,
  part,
  title,
  /**
   * `rail` — overview side panel: one full-width card at a time.
   * `strip` — main column: peek-ahead carousel (unchanged).
   */
  variant = 'strip',
}: {
  spaceSlug: string;
  part: 'around' | 'ask';
  /** A space-chosen title. Missing keeps the default heading. */
  title?: string;
  variant?: 'strip' | 'rail';
}) {
  const locale = useLocale();
  const t = useTranslations('OverviewOps');
  const signalTypes = useTranslations('CoherenceTab');
  const stripRef = useRef<HTMLDivElement>(null);
  const rail = variant === 'rail';
  const cardWidthClass = rail ? 'w-full' : CARD_WIDTH;
  const { resolvedTheme } = useTheme();
  const { open, mode, coherenceSlug, coherenceChannel, openCoherenceChat } =
    useHumanChatPanel();
  const { space, isLoading: spaceLoading } = useSpaceBySlug(spaceSlug);
  const { coherences, isLoading, error, refresh } = useFindCoherences({
    spaceSlug,
    includeArchived: false,
    orderBy: 'mostrecent',
    pageSize: OPENING_SIGNAL_PAGE,
  });
  const {
    votingMode,
    status: votingModeStatus,
    retry: retryVotingMode,
  } = useSignalVotingMode(signalVotingSpaceId(space));
  const { isNonMember, isMembershipPending } = useSignalSpaceMembership(space);

  const noun = useSpaceNoun(space);
  const yourSpace = noun.kind === 'space' ? t('yourSpace') : noun.yourSpace;
  const spaceTitle = space?.title?.trim() || yourSpace;
  const askName = spaceAskShortName(spaceTitle) || yourSpace;
  const spaceMarkUrl = resolveSpaceDisplayLogoUrl(
    space,
    resolvedTheme === 'dark' ? 'dark' : 'light',
  );
  const activeSignalSlug =
    open &&
    mode === 'coherence' &&
    (!coherenceChannel || coherenceChannel === 'signal')
      ? coherenceSlug?.trim() || null
      : null;
  const signals = (coherences ?? [])
    .filter((signal) => signal.title?.trim())
    .slice(0, OPENING_SIGNAL_PAGE);
  const stripWaiting =
    part === 'around' &&
    signals.length === 0 &&
    !error &&
    (isLoading || spaceLoading);
  useBootHold('space-around', stripWaiting, OPENING_HOLD_MS);

  const scrollStrip = (direction: -1 | 1) => {
    const strip = stripRef.current;
    if (!strip) return;
    const card = strip.querySelector('article');
    const styles = window.getComputedStyle(strip);
    const gap = Number.parseFloat(styles.columnGap || styles.gap) || 0;
    const distance = card
      ? card.getBoundingClientRect().width + gap
      : strip.clientWidth * 0.9;
    strip.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  const askTitle = title?.trim() || t('askSpace', { name: askName });
  const aroundTitle =
    title?.trim() ||
    (noun.kind === 'space' ? t('aroundTitle') : noun.aroundTitle);
  const askEyebrow =
    noun.kind === 'space'
      ? t('askSpaceEyebrow', { name: askName })
      : fillSpaceNounTemplate(noun.askSpaceEyebrow, { name: askName });
  const aroundEyebrow =
    noun.kind === 'space' ? t('aroundEyebrow') : noun.aroundEyebrow;
  const noSignals = noun.kind === 'space' ? t('noSignals') : noun.noSignals;

  if (part === 'ask') {
    return (
      <section
        aria-label={askTitle}
        className={SPACE_OVERVIEW_ASK_SECTION_CLASS}
        data-space-overview-ask=""
      >
        <header className="flex w-full flex-col items-start gap-2 text-left">
          <p className={EYEBROW}>
            <Sparkles
              className="size-3.5 shrink-0"
              strokeWidth={1.5}
              aria-hidden
            />
            <span className="min-w-0 truncate">{askEyebrow}</span>
          </p>
          <h2 id="space-overview-ask-title" className={TITLE}>
            {askTitle}
          </h2>
        </header>
        <SidebarProvider
          open
          className={SPACE_OVERVIEW_ASK_PROVIDER_CLASS}
          style={SPACE_OVERVIEW_ASK_PROVIDER_STYLE}
        >
          <AiLeftPanel embed="page" />
        </SidebarProvider>
      </section>
    );
  }

  return (
    <section
      className="flex min-w-0 flex-col gap-4"
      aria-labelledby="space-overview-around-title"
      data-space-overview-around=""
    >
      <header className="flex w-full flex-col items-start gap-2 text-left">
        <div className="flex w-full min-w-0 items-center gap-2 sm:gap-4">
          <p className={cn(EYEBROW, 'flex-1')}>
            <span className="size-3.5 shrink-0 overflow-hidden rounded-full bg-foreground/10">
              <OptimizedAvatarImage
                src={spaceMarkUrl ?? undefined}
                alt=""
                pixelSize={14}
                className="h-full w-full object-cover"
                fallback={
                  <span
                    className="flex h-full w-full items-center justify-center text-[9px] font-medium text-muted-foreground"
                    aria-hidden
                  >
                    {spaceTitle.trim().charAt(0).toUpperCase() || '?'}
                  </span>
                }
              />
            </span>
            <span className="min-w-0 truncate">{spaceTitle}</span>
          </p>
          <p className={cn(EYEBROW, 'max-w-[45%] shrink-0 sm:max-w-[40%]')}>
            <Radio
              className="size-3.5 shrink-0"
              strokeWidth={1.5}
              aria-hidden
            />
            <span className="min-w-0 truncate">{aroundEyebrow}</span>
          </p>
        </div>
        <div className="flex w-full items-center justify-between gap-4">
          <h2 id="space-overview-around-title" className={TITLE}>
            {aroundTitle}
          </h2>
          {signals.length > 0 ? (
            <div
              className={cn(
                'shrink-0 items-center gap-1.5',
                rail ? 'flex' : 'hidden md:flex',
              )}
            >
              <button
                type="button"
                className={ARROW}
                aria-label={t('previousSignals')}
                onClick={() => scrollStrip(-1)}
              >
                <ChevronLeft className="size-4" strokeWidth={1.5} aria-hidden />
              </button>
              <button
                type="button"
                className={ARROW}
                aria-label={t('nextSignals')}
                onClick={() => scrollStrip(1)}
              >
                <ChevronRight
                  className="size-4"
                  strokeWidth={1.5}
                  aria-hidden
                />
              </button>
            </div>
          ) : null}
        </div>
      </header>

      {signals.length === 0 && (isLoading || spaceLoading) ? (
        <div
          className={cn(
            'flex snap-x items-stretch overflow-hidden',
            rail ? 'gap-0' : 'gap-4',
          )}
          aria-busy="true"
          aria-hidden
        >
          {(rail ? [0] : [0, 1, 2]).map((index) => (
            <div
              key={index}
              className={cn(
                `flex min-w-0 ${cardWidthClass} shrink-0 flex-col border border-border p-3`,
                rail && 'bg-background',
                !rail && index === 1 && 'hidden md:flex',
                !rail && index === 2 && 'hidden lg:flex',
              )}
            >
              <div className={cn(CARD_IMAGE, 'bg-foreground/[0.08]')} />
              <div className="mt-1 flex flex-1 flex-col gap-1.5">
                <div className="h-2.5 w-14 bg-foreground/[0.08]" />
                <div className="h-4 w-4/5 bg-foreground/[0.08]" />
                <div className="h-2.5 w-full bg-foreground/[0.06]" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex items-center gap-3">
          <p className="text-2 text-muted-foreground">{t('signalsFailed')}</p>
          <button
            type="button"
            className="inline-flex h-8 items-center border border-border px-3 text-1 text-foreground hover:bg-foreground/5"
            onClick={() => void refresh()}
          >
            {t('retry')}
          </button>
        </div>
      ) : signals.length === 0 ? (
        <p className="max-w-md text-2 text-muted-foreground">{noSignals}</p>
      ) : (
        <div
          ref={stripRef}
          className={cn(
            'flex snap-x snap-mandatory items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
            rail ? 'gap-0' : 'gap-4',
          )}
        >
          {signals.map((signal) => {
            const image = signalListImage(signal, space?.leadImage);
            const typeKey = `types.${signal.type.trim()}`;
            const typeLabel =
              signal.type.trim() && signalTypes.has(typeKey as never)
                ? signalTypes(typeKey as never)
                : signal.type.trim();
            const slug = signal.slug?.trim() || '';
            const selected = Boolean(slug) && activeSignalSlug === slug;
            const openSignalChat = () => {
              if (!slug) return;
              openCoherenceChat(
                signal.roomId?.trim() || null,
                signal.title,
                slug,
                signal.description ?? null,
                spaceSlug,
                { channel: 'signal' },
              );
            };
            return (
              <article
                key={signal.id}
                className={cn(
                  `relative flex min-w-0 ${cardWidthClass} shrink-0 snap-start snap-always flex-col border p-3 transition-colors`,
                  rail ? 'bg-background' : 'bg-transparent',
                  selected
                    ? 'border-foreground ring-1 ring-foreground'
                    : rail
                    ? 'border-border'
                    : 'border-border hover:bg-foreground/[0.02]',
                )}
              >
                <button
                  type="button"
                  className="absolute inset-0 z-0"
                  aria-label={signal.title}
                  aria-pressed={selected}
                  onClick={openSignalChat}
                  disabled={!slug}
                />
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={image}
                    alt=""
                    className={cn(CARD_IMAGE, 'pointer-events-none')}
                  />
                ) : (
                  <div
                    className={cn(
                      CARD_IMAGE,
                      'pointer-events-none bg-accent-3',
                    )}
                  />
                )}
                <div className="pointer-events-none relative z-[1] flex min-h-0 min-w-0 flex-1 flex-col">
                  {typeLabel ? (
                    <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                      {typeLabel}
                    </p>
                  ) : null}
                  <h3 className="mt-1.5 line-clamp-2 min-w-0 break-words text-[16px] font-medium leading-[1.25] text-foreground">
                    {signal.title}
                  </h3>
                  <p className="mb-3 mt-1.5 line-clamp-2 min-w-0 text-[12px] leading-[1.45] text-muted-foreground">
                    {plainText(signal.description ?? '')}
                  </p>
                  <div className="pointer-events-auto mt-auto flex w-full min-w-0 flex-nowrap items-center gap-2 border-t border-border pt-3">
                    <div
                      className="min-w-0 shrink-0"
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      <ActionGate kind="upvote" fullAppPath="" label={null}>
                        <SignalUpvoteButton
                          slug={signal.slug}
                          spaceSlug={spaceSlug}
                          upvotes={signal.upvotes}
                          votingMode={votingMode}
                          votingModeStatus={votingModeStatus}
                          onRetryVotingMode={retryVotingMode}
                          isNonMember={isNonMember}
                          isMembershipPending={isMembershipPending}
                          refresh={refresh}
                          archived={signal.archived}
                          summaryState="ready"
                          className="shrink-0"
                        />
                      </ActionGate>
                    </div>
                    <Link
                      href={
                        slug ? signalDetailPath(locale, spaceSlug, slug) : '#'
                      }
                      aria-disabled={!slug}
                      className="box-border inline-flex h-[36px] min-h-[36px] shrink-0 items-center gap-1.5 border border-border bg-transparent px-3 text-[12px] leading-none text-foreground hover:bg-foreground/5 aria-disabled:pointer-events-none aria-disabled:opacity-50"
                      onClick={(event) => {
                        if (!slug) event.preventDefault();
                      }}
                    >
                      {t('openSignal')}
                      <ChevronRight
                        className="size-3.5"
                        strokeWidth={1.5}
                        aria-hidden
                      />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
