'use client';

import Link from 'next/link';
import { useMemo, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { SpaceScreenHeading, type SpaceTitleIcon } from '@hypha-platform/epics';
import { COHERENCE_TYPES } from '@hypha-platform/core/client';

import './signal-heat-map.css';

const BUCKETS = 4;
/** Attention bands — where energy is gathering vs fading (replaces priority). */
const ATTENTION = ['hot', 'rising', 'quiet', 'cold'] as const;
type Attention = (typeof ATTENTION)[number];
const TITLE = 'craft-page-title min-w-0 text-6 font-medium';
const ARROW =
  'box-border grid h-[36px] w-[36px] min-h-[36px] min-w-[36px] shrink-0 place-items-center border border-border bg-transparent p-0 text-foreground transition-colors hover:bg-foreground/5';

const TYPE_INK: Record<string, string> = {
  Need: 'var(--success-11)',
  Resource: 'var(--neutral-11)',
  Opportunity: 'var(--success-11)',
  Insight: 'var(--info-9)',
  Tension: 'var(--warning-9)',
  Risk: 'var(--error-9)',
  Action: 'var(--accent-11)',
  Impact: 'var(--success-11)',
  Trend: 'var(--warning-11)',
  Proposal: 'var(--accent-11)',
};

type HeatSignal = {
  type: string;
  createdAt?: string | Date | null;
  messages?: number | null;
  upvotes?: {
    netVoteCount?: number | null;
    upvoteCount?: number | null;
  } | null;
};

function timeOf(value: string | Date | null | undefined) {
  if (!value) return null;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

/** Upvotes + discussion volume — relative within the type group. */
function attentionScore(signal: HeatSignal): number {
  const votes = Math.max(
    0,
    signal.upvotes?.netVoteCount ?? signal.upvotes?.upvoteCount ?? 0,
  );
  const messages = Math.max(0, signal.messages ?? 0);
  return votes + messages;
}

function attentionBand(score: number, peak: number): Attention {
  if (peak <= 0 || score <= 0) return 'cold';
  const ratio = score / peak;
  if (ratio >= 0.75) return 'hot';
  if (ratio >= 0.4) return 'rising';
  return 'quiet';
}

function HeatField({
  signals,
  ink,
  attentionLabel,
  recent,
  older,
  cellTitle,
}: {
  signals: HeatSignal[];
  ink: string;
  attentionLabel: (attention: Attention) => string;
  recent: string;
  older: string;
  cellTitle: (
    attention: string,
    count: number,
    start: number,
    end: number,
  ) => string;
}) {
  const matrix = useMemo(() => {
    const times = signals
      .map((signal) => timeOf(signal.createdAt))
      .filter((time): time is number => time != null);
    const newest = times.length > 0 ? Math.max(...times) : 0;
    const oldest = times.length > 0 ? Math.min(...times) : 0;
    const span = Math.max(newest - oldest, 1);
    const peakAttention = Math.max(
      0,
      ...signals.map((signal) => attentionScore(signal)),
    );
    const counts = new Map<string, number>();
    for (const signal of signals) {
      const time = timeOf(signal.createdAt);
      const age = time == null ? 0 : (newest - time) / span;
      const bucket = Math.min(BUCKETS - 1, Math.floor(age * BUCKETS));
      const attention = attentionBand(attentionScore(signal), peakAttention);
      const key = `${attention}|${bucket}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const peak = Math.max(1, ...counts.values());
    return { counts, peak };
  }, [signals]);

  return (
    <div className="mt-3 w-full min-w-0">
      <div
        className="grid w-full items-center gap-1"
        style={{
          gridTemplateColumns: 'auto repeat(4, minmax(1.125rem, 1fr))',
        }}
      >
        {ATTENTION.map((attention) => (
          <div key={attention} className="contents">
            <span className="min-w-0 max-w-[4.25rem] truncate pr-2 text-right text-1 text-neutral-11">
              {attentionLabel(attention)}
            </span>
            {Array.from({ length: BUCKETS }, (_, column) => {
              // Older on the left, recent on the right.
              const bucket = BUCKETS - 1 - column;
              const count = matrix.counts.get(`${attention}|${bucket}`) ?? 0;
              const start = Math.round((bucket / BUCKETS) * 100);
              const end = Math.round(((bucket + 1) / BUCKETS) * 100);
              const heat = count / matrix.peak;
              return (
                <span
                  key={bucket}
                  title={cellTitle(
                    attentionLabel(attention),
                    count,
                    start,
                    end,
                  )}
                  className={
                    count > 0
                      ? 'signal-heat-cell aspect-square w-full border border-border'
                      : 'aspect-square w-full border border-border bg-neutral-4'
                  }
                  style={
                    count > 0
                      ? {
                          backgroundColor: `color-mix(in srgb, ${ink} ${Math.round(
                            28 + heat * 72,
                          )}%, transparent)`,
                          animationDuration: `${Math.round(
                            3200 - heat * 1400,
                          )}ms`,
                          animationDelay: `${bucket * 120}ms`,
                        }
                      : undefined
                  }
                />
              );
            })}
          </div>
        ))}
      </div>
      <div
        className="mt-1.5 grid w-full text-1 text-neutral-11"
        style={{
          gridTemplateColumns: 'auto repeat(4, minmax(1.125rem, 1fr))',
        }}
      >
        <span />
        <span>{older}</span>
        <span className="col-span-2" />
        <span className="text-right">{recent}</span>
      </div>
    </div>
  );
}

function HeatSkeleton() {
  return (
    <div className="flex w-full gap-6 overflow-hidden">
      {Array.from({ length: 2 }, (_, map) => (
        <div
          key={map}
          className="w-[min(100%,11.5rem)] shrink-0 sm:w-[min(100%,13rem)]"
        >
          <div className="h-3 w-20 bg-muted" />
          <div className="mt-3 grid grid-cols-4 gap-1">
            {Array.from({ length: ATTENTION.length * BUCKETS }, (_, cell) => (
              <span
                key={cell}
                className="aspect-square w-full border border-border bg-neutral-4"
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function SignalHeatMaps({
  signals,
  isLoading,
  hrefForType,
  empty,
  title,
  href,
  openLabel,
  eyebrow,
  detail,
  icon,
}: {
  signals: HeatSignal[];
  isLoading: boolean;
  hrefForType: (type: string) => string;
  empty: string;
  /** When set with href + openLabel, owns the section chrome (title, arrows, open). */
  title?: string;
  href?: string;
  openLabel?: string;
  eyebrow?: string;
  detail?: string;
  icon?: SpaceTitleIcon;
}) {
  const tSignals = useTranslations('CoherenceTab');
  const tHeat = useTranslations('TokenHoldingsDashboard');
  const tOps = useTranslations('OverviewOps');
  const stripRef = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => {
    const byType = new Map<string, HeatSignal[]>();
    for (const signal of signals) {
      const list = byType.get(signal.type) ?? [];
      list.push(signal);
      byType.set(signal.type, list);
    }
    return COHERENCE_TYPES.flatMap((type) => {
      const items = byType.get(type);
      return items && items.length > 0 ? [{ type, items }] : [];
    })
      .sort((left, right) => right.items.length - left.items.length)
      .slice(0, 4);
  }, [signals]);

  const showHeader = Boolean(title && href && openLabel);
  const showArrows = !isLoading && groups.length > 1;

  const scrollStrip = (direction: -1 | 1) => {
    const strip = stripRef.current;
    if (!strip) return;
    const card = strip.querySelector<HTMLElement>('[data-heat-map]');
    const distance = (card?.offsetWidth ?? 208) + 24;
    strip.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  const attentionLabel = (attention: Attention) => {
    const key =
      attention === 'hot'
        ? 'signals.attentionHot'
        : attention === 'rising'
        ? 'signals.attentionRising'
        : attention === 'quiet'
        ? 'signals.attentionQuiet'
        : 'signals.attentionCold';
    return tHeat(key);
  };

  const maps = isLoading ? (
    <HeatSkeleton />
  ) : groups.length === 0 ? (
    <p className="text-2 text-neutral-11">{empty}</p>
  ) : (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <div
        ref={stripRef}
        className="-mx-1 flex w-full min-w-0 gap-6 overflow-x-auto px-1 pb-1"
      >
        {groups.map((group) => {
          const label = tSignals.has(`types.${group.type}` as 'types.Need')
            ? tSignals(`types.${group.type}` as 'types.Need')
            : group.type;
          return (
            <Link
              key={group.type}
              data-heat-map
              href={hrefForType(group.type)}
              className="block w-[min(100%,11.5rem)] shrink-0 hover:opacity-80 sm:w-[min(100%,13rem)]"
            >
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="truncate text-1 uppercase tracking-[0.12em] text-muted-foreground">
                  {label}
                </span>
                <span className="shrink-0 text-2 tabular-nums text-foreground">
                  {group.items.length}
                </span>
              </span>
              <HeatField
                signals={group.items}
                ink={TYPE_INK[group.type] ?? 'var(--accent-11)'}
                attentionLabel={attentionLabel}
                recent={tHeat('signals.recent')}
                older={tHeat('signals.older')}
                cellTitle={(attention, cellCount, start, end) =>
                  tHeat('signals.cellTitle', {
                    attention,
                    count: cellCount,
                    start,
                    end,
                  })
                }
              />
            </Link>
          );
        })}
      </div>
      <div className="flex items-center gap-2 text-1 text-neutral-11">
        <span>{tHeat('signals.lowActivity')}</span>
        <span className="h-2 w-8 bg-neutral-4" />
        <span className="h-2 w-8 bg-foreground" />
        <span>{tHeat('signals.highActivity')}</span>
      </div>
    </div>
  );

  if (!showHeader) {
    return (
      <div className="flex w-full min-w-0 flex-col gap-4 border border-border !bg-transparent p-4">
        {maps}
      </div>
    );
  }

  return (
    <section className="flex min-w-0 flex-col gap-4 border border-border !bg-transparent p-4">
      {eyebrow && detail && icon ? (
        <SpaceScreenHeading
          as="h2"
          icon={icon}
          eyebrow={eyebrow}
          detail={detail}
          title={title ?? ''}
          actions={
            <div className="flex shrink-0 items-center gap-1.5">
              {showArrows ? (
                <div className="hidden items-center gap-1.5 md:flex">
                  <button
                    type="button"
                    className={ARROW}
                    aria-label={tOps('previousHeatMaps')}
                    onClick={() => scrollStrip(-1)}
                  >
                    <ChevronLeft
                      className="size-4"
                      strokeWidth={1.5}
                      aria-hidden
                    />
                  </button>
                  <button
                    type="button"
                    className={ARROW}
                    aria-label={tOps('nextHeatMaps')}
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
              <Link
                href={href!}
                className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
              >
                {openLabel}
              </Link>
            </div>
          }
        />
      ) : (
        <header className="flex w-full items-center justify-between gap-4">
          <h2 className={TITLE}>{title}</h2>
          <div className="flex shrink-0 items-center gap-1.5">
            {showArrows ? (
              <div className="hidden items-center gap-1.5 md:flex">
                <button
                  type="button"
                  className={ARROW}
                  aria-label={tOps('previousHeatMaps')}
                  onClick={() => scrollStrip(-1)}
                >
                  <ChevronLeft
                    className="size-4"
                    strokeWidth={1.5}
                    aria-hidden
                  />
                </button>
                <button
                  type="button"
                  className={ARROW}
                  aria-label={tOps('nextHeatMaps')}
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
            <Link
              href={href!}
              className="shrink-0 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
            >
              {openLabel}
            </Link>
          </div>
        </header>
      )}
      <div className="min-w-0">{maps}</div>
    </section>
  );
}
