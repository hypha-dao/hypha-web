import { toCalendarEventsInRange } from '../schedule/calendar-events';
import { isJoinableScheduledItem } from '../schedule/meeting-url';
import { getEventDurationMs } from '../schedule/recurrence';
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

const MISSION_WORD_CHAR = /[\p{L}\p{N}]/u;

function isMissionWordChar(ch: string | undefined): boolean {
  return ch != null && MISSION_WORD_CHAR.test(ch);
}

function isUtf16LowSurrogate(ch: string | undefined): boolean {
  if (ch == null) return false;
  const code = ch.charCodeAt(0);
  return code >= 0xdc00 && code <= 0xdfff;
}

/** Whole code point immediately before `index` (UTF-16-safe). */
function missionCharBefore(source: string, index: number): string | undefined {
  if (index <= 0) return undefined;
  if (index >= 2 && isUtf16LowSurrogate(source[index - 1])) {
    return source.slice(index - 2, index);
  }
  return source[index - 1];
}

/** Whole code point at `index`, or `undefined` at end of string. */
function missionCharAt(source: string, index: number): string | undefined {
  const codePoint = source.codePointAt(index);
  return codePoint === undefined ? undefined : String.fromCodePoint(codePoint);
}

/** Line is only `-`, `*` or `_` (one kind), count ≥ 3, spaces allowed. */
function isThematicBreakLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length === 0) return false;
  let marker: string | undefined;
  let count = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === ' ' || ch === '\t') continue;
    if (ch !== '-' && ch !== '*' && ch !== '_') return false;
    if (marker === undefined) marker = ch;
    else if (ch !== marker) return false;
    count += 1;
  }
  return count >= 3;
}

function dropThematicBreakLines(source: string): string {
  return source
    .split('\n')
    .filter((line) => !isThematicBreakLine(line))
    .join('\n');
}

function isUnderscoreCloser(
  source: string,
  index: number,
  markerLen: 1 | 2,
): boolean {
  if (index + markerLen > source.length) return false;
  if (source[index] !== '_') return false;
  if (markerLen === 2 && source[index + 1] !== '_') return false;
  return !isMissionWordChar(missionCharAt(source, index + markerLen));
}

/** Next `_` / `__` closer index at or after each offset, or -1. */
function nextUnderscoreClosers(source: string): {
  nextSingle: Int32Array;
  nextDouble: Int32Array;
} {
  const n = source.length;
  const nextSingle = new Int32Array(n + 1);
  const nextDouble = new Int32Array(n + 1);
  nextSingle[n] = -1;
  nextDouble[n] = -1;
  let single = -1;
  let double = -1;
  for (let k = n - 1; k >= 0; k -= 1) {
    if (isUnderscoreCloser(source, k, 1)) single = k;
    if (isUnderscoreCloser(source, k, 2)) double = k;
    nextSingle[k] = single;
    nextDouble[k] = double;
  }
  return { nextSingle, nextDouble };
}

/**
 * Unwrap `_x_` / `__x__` only when the markers sit on non-word edges, so
 * `foo_bar` and in-word hyphens stay intact. Closers are precomputed in one
 * backward pass so unmatched openers stay linear.
 */
function unwrapUnderscoreEmphasis(source: string): string {
  const { nextSingle, nextDouble } = nextUnderscoreClosers(source);
  let out = '';
  let i = 0;
  while (i < source.length) {
    if (source[i] !== '_') {
      out += source[i];
      i += 1;
      continue;
    }
    const prev = missionCharBefore(source, i);
    if (isMissionWordChar(prev)) {
      out += '_';
      i += 1;
      continue;
    }
    const markerLen = source[i + 1] === '_' ? 2 : 1;
    const innerStart = i + markerLen;
    const from = innerStart + 1;
    const closers = markerLen === 2 ? nextDouble : nextSingle;
    const close = from < closers.length ? closers[from] ?? -1 : -1;
    if (close < 0) {
      out += source[i];
      i += 1;
      continue;
    }
    out += source.slice(innerStart, close);
    i = close + markerLen;
  }
  return out;
}

/**
 * Mission-only: drop fenced code, links, ATX marks, underscore emphasis at
 * word edges, and `*`/`#`/`>`/`\`` wrappers. Hyphens and in-word underscores
 * stay intact. Empty after strip is skipped by {@link firstTwoMarkdownParagraphs}.
 */
function stripMissionMarkdownToPlain(source: string): string {
  const withoutCode = source
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '');
  return unwrapUnderscoreEmphasis(withoutCode)
    .replace(/[*#>`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * First two prose paragraphs of Compass mission markdown. Headings are skipped
 * via {@link firstMarkdownParagraph}. Empty when there is no mission text.
 */
export function firstTwoMarkdownParagraphs(source: string): {
  heading: string;
  body: string;
} {
  const chunks = dropThematicBreakLines(source.replace(/\r\n/g, '\n'))
    .trim()
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  const paragraphs: string[] = [];
  for (const chunk of chunks) {
    const stripped = chunk.replace(/^(?:#{1,6}\s+.*(?:\n|$))+/, '').trim();
    if (!stripped) continue;
    const paragraph = firstMarkdownParagraph(stripped);
    if (!paragraph) continue;
    const plain = stripMissionMarkdownToPlain(paragraph);
    if (!plain) continue;
    paragraphs.push(plain);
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
  const nowMs = now.getTime();
  const rows: UpcomingCallRow[] = [];
  for (const item of items) {
    if (!CALL_TYPES.has(item.type)) continue;
    const dur = getEventDurationMs(item.startsAt, item.endsAt);
    const range = {
      from: new Date(Math.min(from.getTime(), nowMs - dur)),
      to,
    };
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

export function isLocalCalendarDay(
  date: Date,
  now: Date,
  timeZone?: string,
): boolean {
  if (!timeZone) {
    return (
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate()
    );
  }
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(date) === fmt.format(now);
}

/** Delay until the next call end, capped at 60s so setTimeout stays in range. */
export function nextNowRefreshDelayMs(
  nowMs: number,
  endTimes: readonly number[],
): number {
  const upcoming = endTimes.filter((end) => end > nowMs);
  if (upcoming.length === 0) return 60_000;
  return Math.min(60_000, Math.max(0, Math.min(...upcoming) - nowMs));
}

/** JOIN when the item is joinable and the call is live, or it starts today. */
export function isUpcomingCallJoinable(
  start: Date,
  end: Date,
  item: {
    type: string;
    matrixAutoLink?: boolean;
    meetingUrl?: string | null;
  },
  now: Date,
  timeZone?: string,
): boolean {
  if (!isJoinableScheduledItem(item)) return false;
  const nowMs = now.getTime();
  const ongoing = start.getTime() <= nowMs && nowMs < end.getTime();
  return ongoing || isLocalCalendarDay(start, now, timeZone);
}

/**
 * `null` when the source failed with no payload — render an em dash.
 * `0` after a successful empty response, including a last-good 0 during a
 * refresh error. Callers must pass whether the collection is defined, not
 * whether the count is truthy.
 */
export function missionStatAmount(
  error: unknown,
  hasPayload: boolean,
  value: number,
): number | null {
  if (error != null && !hasPayload) return null;
  return value;
}

export type QuestSortable = {
  status: string;
  latestUpdateAt?: string | Date | null;
  updatedAt?: string | Date | null;
  targetDate?: string | null;
};

/**
 * Active quests only, most recently updated first, capped.
 * Uses `latestUpdateAt` (same stamp as listSpaceQuests / recentactivity),
 * falling back to `updatedAt`.
 */
export function selectActiveQuests<T extends QuestSortable>(
  quests: readonly T[],
  limit = 2,
): T[] {
  return [...quests]
    .filter((quest) => quest.status === 'active')
    .sort(
      (left, right) =>
        stampOf(right.latestUpdateAt ?? right.updatedAt) -
        stampOf(left.latestUpdateAt ?? left.updatedAt),
    )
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

export function liquidTreasuryTotalUsd(
  rows: readonly LiquidTreasuryRow[],
): number {
  return rows.reduce((sum, row) => sum + row.usdEqual, 0);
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
