import type { SignalSort } from '@hypha-platform/core/client';

const STORED_SIGNAL_SORTS = ['new', 'top-voters', 'top-power'] as const;

/** One sort preference for this browser, shared across spaces. */
export const SIGNAL_FEED_SORT_STORAGE_KEY = 'hypha.coherenceFeedSort';

function parseStoredSignalSort(raw: string | null): SignalSort {
  return (STORED_SIGNAL_SORTS as readonly string[]).includes(raw ?? '')
    ? (raw as SignalSort)
    : 'new';
}

export function readStoredSignalFeedSort(): SignalSort {
  if (typeof window === 'undefined') return 'new';
  try {
    return parseStoredSignalSort(
      window.localStorage.getItem(SIGNAL_FEED_SORT_STORAGE_KEY),
    );
  } catch {
    return 'new';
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
