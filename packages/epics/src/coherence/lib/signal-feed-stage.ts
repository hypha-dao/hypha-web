export const SIGNAL_FEED_STAGES = [
  'open',
  'discussion',
  'converted',
  'archived',
] as const;

export type SignalFeedStage = (typeof SIGNAL_FEED_STAGES)[number];

export const DEFAULT_SIGNAL_FEED_STAGE: SignalFeedStage = 'open';

/** One stage for this browser, shared across spaces. */
export const SIGNAL_FEED_STAGE_STORAGE_KEY = 'hypha.signalFeedStage';

export function parseSignalFeedStage(
  raw: string | null | undefined,
): SignalFeedStage | null {
  return (SIGNAL_FEED_STAGES as readonly string[]).includes(raw ?? '')
    ? (raw as SignalFeedStage)
    : null;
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
 * Archived wins. A finished progress status is Converted. A comment puts it
 * In Discussion. Everything else is Open.
 */
export function signalFeedStage(
  signal: {
    archived?: boolean | null;
    messages?: number | null;
    progressStatus?: string | null;
  },
  doneStatuses: ReadonlySet<string>,
): SignalFeedStage {
  if (signal.archived === true) return 'archived';
  const status = signal.progressStatus?.trim();
  if (status && doneStatuses.has(status)) return 'converted';
  if ((signal.messages ?? 0) > 0) return 'discussion';
  return 'open';
}
