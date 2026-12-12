import { toCalendarEventsInRange } from '../schedule/calendar-events';
import type { ScheduledItem } from '../schedule/types';
import { firstMarkdownParagraph } from '../space-context/markdown';
import { parseQuestCalendarDate } from '../space-quests/calendar-date';

const CALL_TYPES = new Set(['call', 'meeting']);
const UPCOMING_CALL_HORIZON_DAYS = 90;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const LIQUID_TREASURY_SYMBOLS = ['USDC', 'EURC', 'ETH'] as const;
export type LiquidTreasurySymbol = (typeof LIQUID_TREASURY_SYMBOLS)[number];

export type LiquidTreasuryRow = {
  symbol: LiquidTreasurySymbol;
  value: number;
  usdEqual: number;
};

export function stampOf(value: string | Date | null | undefined): number {
  if (!value) return 0;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

/**
 * First two prose paragraphs of Compass mission markdown. Headings are skipped
 * via {@link firstMarkdownParagraph}. Empty when there is no mission text.
 */
export function firstTwoMarkdownParagraphs(source: string): {
  heading: string;
  body: string;
} {
  const chunks = source
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  const paragraphs: string[] = [];
  for (const chunk of chunks) {
    if (/^#{1,6}\s/.test(chunk)) continue;
    const paragraph = firstMarkdownParagraph(chunk);
    if (!paragraph) continue;
    paragraphs.push(paragraph);
    if (paragraphs.length === 2) break;
  }
  return {
    heading: paragraphs[0] ?? '',
    body: paragraphs[1] ?? '',
  };
}

export type UpcomingCallRow = {
  id: string;
  title: string;
  start: Date;
  end: Date;
  item: ScheduledItem;
};

/**
 * Calls and meetings that have not ended, from `now` (live included), sorted
 * by start ascending, capped. Non-call calendar items are excluded.
 */
export function selectUpcomingCalls(
  items: readonly ScheduledItem[],
  now: Date,
  limit = 3,
): UpcomingCallRow[] {
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(from.getDate() + UPCOMING_CALL_HORIZON_DAYS);
  to.setHours(23, 59, 59, 999);
  const range = { from, to };
  const nowMs = now.getTime();
  const rows: UpcomingCallRow[] = [];
  for (const item of items) {
    if (!CALL_TYPES.has(item.type)) continue;
    for (const event of toCalendarEventsInRange(item, range)) {
      if (event.end.getTime() <= nowMs) continue;
      rows.push({
        id: event.id,
        title: event.title,
        start: event.start,
        end: event.end,
        item,
      });
    }
  }
  rows.sort((left, right) => left.start.getTime() - right.start.getTime());
  return rows.slice(0, Math.max(0, limit));
}

export function isLocalCalendarDay(date: Date, now: Date): boolean {
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

export type QuestSortable = {
  status: string;
  targetDate?: string | null;
};

/** Active quests only, nearest target date first, no date last, capped. */
export function selectActiveQuests<T extends QuestSortable>(
  quests: readonly T[],
  limit = 2,
): T[] {
  return [...quests]
    .filter((quest) => quest.status === 'active')
    .sort((left, right) => {
      const leftDate = parseQuestCalendarDate(left.targetDate);
      const rightDate = parseQuestCalendarDate(right.targetDate);
      if (!leftDate && !rightDate) return 0;
      if (!leftDate) return 1;
      if (!rightDate) return -1;
      return (
        Date.UTC(leftDate.year, leftDate.month - 1, leftDate.day) -
        Date.UTC(rightDate.year, rightDate.month - 1, rightDate.day)
      );
    })
    .slice(0, Math.max(0, limit));
}

export function formatQuestTargetShort(
  targetDate: string | null | undefined,
  locale: string,
): string | null {
  const parsed = parseQuestCalendarDate(targetDate);
  if (!parsed) return null;
  const utc = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  return new Intl.DateTimeFormat(locale.trim() || 'en', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(utc);
}

export function questMilestoneProgress(quest: {
  status: string;
  milestones: readonly { status: string }[];
}): { current: number; total: number; percent: number } {
  const total = quest.milestones.length;
  if (total === 0) return { current: 0, total: 0, percent: 0 };
  const doneCount = quest.milestones.filter(
    (milestone) => milestone.status === 'done',
  ).length;
  const inProgressIndex = quest.milestones.findIndex(
    (milestone) => milestone.status === 'in_progress',
  );
  const current =
    quest.status === 'completed' || doneCount === total
      ? total
      : inProgressIndex >= 0
      ? inProgressIndex + 1
      : Math.min(total, doneCount + 1);
  const percent =
    quest.status === 'completed' || doneCount === total
      ? 100
      : Math.max(12, Math.round(((doneCount + 0.5) / total) * 100));
  return { current, total, percent: Math.min(100, percent) };
}

export type SignalSortable = {
  archived?: boolean | null;
  createdAt?: string | Date | null;
  upvotes?: { netVoteCount?: number | null } | null;
};

/**
 * Signals created in the last 7 days, not archived, ranked by net vote
 * descending (ties: newest first), capped.
 */
export function selectTopSignalsLast7Days<T extends SignalSortable>(
  signals: readonly T[],
  nowMs: number,
  limit = 2,
): T[] {
  const cutoff = nowMs - WEEK_MS;
  return [...signals]
    .filter((signal) => !signal.archived && stampOf(signal.createdAt) >= cutoff)
    .sort((left, right) => {
      const net =
        (right.upvotes?.netVoteCount ?? 0) - (left.upvotes?.netVoteCount ?? 0);
      if (net !== 0) return net;
      return stampOf(right.createdAt) - stampOf(left.createdAt);
    })
    .slice(0, Math.max(0, limit));
}

/** Always USDC, EURC, ETH — zero when missing. */
export function liquidTreasuryRows(
  assets: readonly {
    symbol: string;
    value: number;
    usdEqual: number;
  }[],
): LiquidTreasuryRow[] {
  return LIQUID_TREASURY_SYMBOLS.map((symbol) => {
    const match = assets.find(
      (asset) => asset.symbol.trim().toUpperCase() === symbol,
    );
    return {
      symbol,
      value:
        typeof match?.value === 'number' && Number.isFinite(match.value)
          ? match.value
          : 0,
      usdEqual:
        typeof match?.usdEqual === 'number' && Number.isFinite(match.usdEqual)
          ? match.usdEqual
          : 0,
    };
  });
}
