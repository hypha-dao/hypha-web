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
 * The rows for `keys`, in the order of `keys`. A key with no row is left out,
 * and so is a row whose key is not listed.
 */
export function rowsInKeyOrder<Row>(
  keys: readonly string[],
  rows: readonly Row[],
  keyOf: (row: Row) => string,
): Row[] {
  const found = new Map<string, Row>();
  for (const row of rows) {
    const key = keyOf(row);
    if (!found.has(key)) found.set(key, row);
  }
  return keys.flatMap((key) => {
    const row = found.get(key);
    return row === undefined ? [] : [row];
  });
}

/**
 * One row per quest with the viewer's role on it. They lead when
 * `leadPersonId` is theirs, or when no lead person is set and one of their
 * member rows is labelled lead; otherwise they are a member.
 */
export function memberHomeQuestsFromRows<
  Row extends { id: number; leadPersonId: number | null },
>(
  rows: readonly Row[],
  memberRows: ReadonlyArray<{ questId: number; roleLabel: string | null }>,
  personId: number,
): Array<Row & { role: 'lead' | 'member' }> {
  const leadByRole = new Set(
    memberRows
      .filter((row) => row.roleLabel?.trim().toLowerCase() === 'lead')
      .map((row) => row.questId),
  );
  const seen = new Set<number>();
  const quests: Array<Row & { role: 'lead' | 'member' }> = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    const lead =
      row.leadPersonId === personId ||
      (row.leadPersonId == null && leadByRole.has(row.id));
    quests.push({ ...row, role: lead ? 'lead' : 'member' });
  }
  return quests;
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
