import { POLL } from '../common/poll-intervals';

/**
 * Poll while a vote is open, then while any role is still active so expiry
 * can land without a reload. `nowMs` is passed in so tests can use a fixed
 * clock; active rows keep polling even after `endsAt` until the server
 * returns `expired`.
 */
export function coreContributorRefreshIntervalMs(
  rows: readonly { status: string; endsAt: string | null }[],
  nowMs: number,
): number {
  void nowMs;
  if (rows.some((row) => row.status === 'proposed')) return POLL.LIVE;
  if (rows.some((row) => row.status === 'active')) return POLL.BACKGROUND;
  return 0;
}
