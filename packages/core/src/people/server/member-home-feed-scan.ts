import { toCalendarEventsInRange } from '../../schedule/calendar-events';
import { getEventDurationMs } from '../../schedule/recurrence';
import type { ScheduledItem } from '../../schedule/types';

/**
 * Reads candidate pages until one comes back short, `enough` says the caller
 * has what it needs, or the page cap is reached. Filtering happens per page,
 * so a page whose rows are all filtered out does not end the scan.
 */
export async function collectPages<Row, Kept>({
  pageSize,
  maxPages,
  readPage,
  keep,
  enough,
}: {
  pageSize: number;
  maxPages: number;
  readPage: (offset: number, limit: number) => Promise<Row[]>;
  keep: (rows: Row[]) => Promise<Kept[]> | Kept[];
  enough?: (kept: readonly Kept[]) => boolean;
}): Promise<Kept[]> {
  const kept: Kept[] = [];
  for (let page = 0; page < maxPages; page += 1) {
    const rows = await readPage(page * pageSize, pageSize);
    if (rows.length > 0) kept.push(...(await keep(rows)));
    if (rows.length < pageSize || enough?.(kept)) break;
  }
  return kept;
}

/**
 * The rows for `pinned` keys first, in that order, then rows from `readFill`
 * that are not listed yet, up to `limit`. `readFill` is only read when pinned
 * rows leave room, and is told how many more rows are wanted.
 */
export async function pinThenFill<Row>({
  pinned,
  limit,
  keyOf,
  readPinned,
  readFill,
}: {
  pinned: readonly string[];
  limit: number;
  keyOf: (row: Row) => string;
  readPinned: () => Promise<Row[]>;
  readFill: (wanted: number) => Promise<Row[]>;
}): Promise<Row[]> {
  if (limit <= 0) return [];
  const found = new Map<string, Row>();
  for (const row of await readPinned()) found.set(keyOf(row), row);
  const rows: Row[] = [];
  for (const key of pinned) {
    if (rows.length >= limit) return rows;
    if (found.has(key)) rows.push(found.get(key) as Row);
  }
  if (rows.length >= limit) return rows;
  const listed = new Set(rows.map(keyOf));
  for (const row of await readFill(limit - rows.length)) {
    const key = keyOf(row);
    if (listed.has(key)) continue;
    listed.add(key);
    rows.push(row);
    if (rows.length >= limit) break;
  }
  return rows;
}

/**
 * Occurrences of a call that overlap the window, recurring or not. Reaches
 * back one call length, so an occurrence that started before the window and
 * is still running (an overnight call, or the last one of a series) stays in.
 */
export function callOccurrencesInWindow(
  item: ScheduledItem,
  window: { from: Date; to: Date },
): Array<{ id: string; start: Date; end: Date }> {
  const duration = getEventDurationMs(item.startsAt, item.endsAt);
  const range = {
    from: new Date(window.from.getTime() - duration),
    to: window.to,
  };
  return toCalendarEventsInRange(item, range, { exclusiveEnd: true })
    .filter((occurrence) => occurrence.end.getTime() > window.from.getTime())
    .map(({ id, start, end }) => ({ id, start, end }));
}
