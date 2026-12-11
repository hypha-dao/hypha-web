import {
  DEFAULT_SIGNAL_SORT,
  DEFAULT_SIGNAL_TIME_FRAME,
  SIGNAL_SORTS,
  parseSignalTimeFrame,
  type SignalSort,
  type SignalTimeFrame,
} from '@hypha-platform/core/client';

/** One sort preference for this browser, shared across spaces. */
export const SIGNAL_FEED_SORT_STORAGE_KEY = 'hypha.coherenceFeedSort';

/** One time-window preference for this browser, shared across spaces. */
export const SIGNAL_FEED_TIME_FRAME_STORAGE_KEY =
  'hypha.coherenceFeedTimeFrame';

function parseStoredSignalSort(raw: string | null): SignalSort {
  return (SIGNAL_SORTS as readonly string[]).includes(raw ?? '')
    ? (raw as SignalSort)
    : DEFAULT_SIGNAL_SORT;
}

export function readStoredSignalFeedSort(): SignalSort {
  if (typeof window === 'undefined') return DEFAULT_SIGNAL_SORT;
  try {
    return parseStoredSignalSort(
      window.localStorage.getItem(SIGNAL_FEED_SORT_STORAGE_KEY),
    );
  } catch {
    return DEFAULT_SIGNAL_SORT;
  }
}

export function writeStoredSignalFeedSort(sort: SignalSort): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SIGNAL_FEED_SORT_STORAGE_KEY, sort);
  } catch {
    // ignore quota / privacy mode
  }
}

export function readStoredSignalFeedTimeFrame(): SignalTimeFrame {
  if (typeof window === 'undefined') return DEFAULT_SIGNAL_TIME_FRAME;
  try {
    const raw = window.localStorage.getItem(SIGNAL_FEED_TIME_FRAME_STORAGE_KEY);
    if (raw == null) return DEFAULT_SIGNAL_TIME_FRAME;
    return parseSignalTimeFrame(raw);
  } catch {
    return DEFAULT_SIGNAL_TIME_FRAME;
  }
}

export function writeStoredSignalFeedTimeFrame(
  timeFrame: SignalTimeFrame,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SIGNAL_FEED_TIME_FRAME_STORAGE_KEY, timeFrame);
  } catch {
    // ignore quota / privacy mode
  }
}
