import { POLL } from '../common/poll-intervals';

/**
 * Poll while a vote is open, then until an active term ends so expiry can
 * show without a reload. `nowMs` is passed in so tests can use a fixed clock.
 */
export function coreContributorRefreshIntervalMs(
  rows: readonly { status: string; endsAt: string | null }[],
  nowMs: number,
): number {
  if (rows.some((row) => row.status === 'proposed')) return POLL.LIVE;
  if (
    rows.some((row) => {
      if (row.status !== 'active' || row.endsAt == null) return false;
      const ends = Date.parse(row.endsAt);
      return Number.isFinite(ends) && ends > nowMs;
    })
  ) {
    return POLL.BACKGROUND;
  }
  return 0;
}
