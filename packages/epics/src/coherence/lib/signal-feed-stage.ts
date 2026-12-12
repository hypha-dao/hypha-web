export const SIGNAL_FEED_STAGES = ['live', 'archived'] as const;

export type SignalFeedStage = (typeof SIGNAL_FEED_STAGES)[number];

export const DEFAULT_SIGNAL_FEED_STAGE: SignalFeedStage = 'live';

/** One stage for this browser, shared across spaces. */
export const SIGNAL_FEED_STAGE_STORAGE_KEY = 'hypha.signalFeedStage';

const LEGACY_LIVE_STAGES = new Set(['open', 'discussion']);

export function parseSignalFeedStage(
  raw: string | null | undefined,
): SignalFeedStage | null {
  if ((SIGNAL_FEED_STAGES as readonly string[]).includes(raw ?? '')) {
    return raw as SignalFeedStage;
  }
  // Older Open / In discussion links and stored tabs both map onto Live.
  if (LEGACY_LIVE_STAGES.has(raw ?? '')) return 'live';
  return null;
}

function readStoredStage(): SignalFeedStage {
  if (typeof window === 'undefined') return DEFAULT_SIGNAL_FEED_STAGE;
  try {
    return (
      parseSignalFeedStage(
        window.localStorage.getItem(SIGNAL_FEED_STAGE_STORAGE_KEY),
      ) ?? DEFAULT_SIGNAL_FEED_STAGE
    );
  } catch {
    return DEFAULT_SIGNAL_FEED_STAGE;
  }
}

export function readStoredSignalFeedStage(): SignalFeedStage {
  return readStoredStage();
}

export function writeStoredSignalFeedStage(stage: SignalFeedStage): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SIGNAL_FEED_STAGE_STORAGE_KEY, stage);
  } catch {
    // ignore quota / privacy mode
  }
}

/**
 * Where a signal sits in the feed.
 * Archived wins. Everything else is Live (open and in-discussion together).
 * A dedicated Converted stage (via links) is deferred — see #2812.
 */
export function signalFeedStage(signal: {
  archived?: boolean | null;
  messages?: number | null;
}): SignalFeedStage {
  if (signal.archived === true) return 'archived';
  return 'live';
}
