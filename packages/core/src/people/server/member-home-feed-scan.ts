import { toCalendarEventsInRange } from '../../schedule/calendar-events';
import { getEventDurationMs } from '../../schedule/recurrence';
import type { ScheduledItem } from '../../schedule/types';

/**
 * Reads candidate pages until one comes back short, `enough` says the caller
 * has what it needs, or the page cap is reached. Filtering happens per page,
 * so a page whose rows are all filtered out does not end the scan.
 *
 * `onTruncated` is called when the scan stops at the page cap with a full
 * last page: there can be rows it did not read. A caller whose list must be
 * whole throws from it.
 */
export async function collectPages<Row, Kept>({
  pageSize,
  maxPages,
  readPage,
  keep,
  enough,
  onTruncated,
}: {
  pageSize: number;
  maxPages: number;
  readPage: (offset: number, limit: number) => Promise<Row[]>;
  keep: (rows: Row[]) => Promise<Kept[]> | Kept[];
  enough?: (kept: readonly Kept[]) => boolean;
  onTruncated?: () => void;
}): Promise<Kept[]> {
  const kept: Kept[] = [];
  for (let page = 0; page < maxPages; page += 1) {
    const rows = await readPage(page * pageSize, pageSize);
    if (rows.length > 0) kept.push(...(await keep(rows)));
    if (rows.length < pageSize || enough?.(kept)) return kept;
  }
  onTruncated?.();
  return kept;
}

/**
 * Every row of a list that is read a page at a time, each once. A row can
 * move between pages while they are read (it was changed meanwhile), so a row
 * read twice is kept once. Throws when the page cap is reached with rows
 * still unread: the list would not be whole, and the caller says so.
 */
export async function readEveryRow<Row extends { id: number }>({
  pageSize,
  maxPages,
  readPage,
}: {
  pageSize: number;
  maxPages: number;
  readPage: (page: { limit: number; offset: number }) => Promise<Row[]>;
}): Promise<Row[]> {
  const seen = new Set<number>();
  return collectPages({
    pageSize,
    maxPages,
    readPage: (offset, limit) => readPage({ limit, offset }),
    keep: (rows) =>
      rows.filter((row) => {
        if (seen.has(row.id)) return false;
        seen.add(row.id);
        return true;
      }),
    onTruncated: () => {
      throw new Error(
        `list is longer than ${pageSize * maxPages} rows: not read whole`,
      );
    },
  });
}

/** What the chain answered about votes: cast, or not read. */
export type ProposalVotesRead = {
  voted: Set<number>;
  /** Proposals whose vote could not be read. Not the same as "not voted". */
  unread: Set<number>;
};

/**
 * The votes of this wallet on `proposalIds`, asking once more for the ones
 * that could not be read. What is still unread after that stays in `unread`.
 */
export async function readProposalVotesTwice(
  proposalIds: readonly number[],
  read: (proposalIds: number[]) => Promise<ProposalVotesRead>,
): Promise<ProposalVotesRead> {
  const first = await read([...proposalIds]);
  if (first.unread.size === 0) return first;
  const again = await read([...first.unread]);
  return {
    voted: new Set([...first.voted, ...again.voted]),
    unread: again.unread,
  };
}

/**
 * `open` when the vote of every proposal in it was read. A proposal whose
 * vote is unread may be one the member has voted on, so the read fails and
 * the list says it could not be loaded instead of showing it. An unread vote
 * on a proposal that is not listed anyway (closed, withdrawn) changes nothing.
 */
export function requireVotesRead<T extends { web3ProposalId: number }>(
  open: T[],
  unread: ReadonlySet<number>,
): T[] {
  const unknown = open.filter((row) => unread.has(row.web3ProposalId));
  if (unknown.length > 0) {
    throw new Error(
      `votes on ${unknown.length} open proposal(s) could not be read`,
    );
  }
  return open;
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
