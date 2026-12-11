import { describe, expect, it } from 'vitest';
import { DEFAULT_SIGNAL_FEED_STAGE } from '../signal-feed-stage';
import {
  LEGACY_TOP_WINDOW_QUERY_KEY,
  replaceSignalFeedQuery,
  resolveSignalFeedTimeFrame,
  SIGNAL_TIME_FRAME_QUERY_KEY,
} from '../signal-feed-query';

describe('legacy top window migration', () => {
  it('keeps week from top=7d after a stage change when the stored window is month', () => {
    const storedTimeFrame = 'month' as const;
    const search = 'sort=top-power&top=7d';
    const initial = new URLSearchParams(search);
    expect(
      resolveSignalFeedTimeFrame(
        initial.get(SIGNAL_TIME_FRAME_QUERY_KEY),
        initial.get(LEGACY_TOP_WINDOW_QUERY_KEY),
        storedTimeFrame,
      ),
    ).toBe('week');

    const next = replaceSignalFeedQuery(
      search,
      'stage',
      'archived',
      DEFAULT_SIGNAL_FEED_STAGE,
    );
    expect(
      resolveSignalFeedTimeFrame(
        next.get(SIGNAL_TIME_FRAME_QUERY_KEY),
        next.get(LEGACY_TOP_WINDOW_QUERY_KEY),
        storedTimeFrame,
      ),
    ).toBe('week');
    expect(next.get(SIGNAL_TIME_FRAME_QUERY_KEY)).toBe('week');
    expect(next.get(LEGACY_TOP_WINDOW_QUERY_KEY)).toBeNull();
  });

  it('writes t=week when migrating top=now with no t param', () => {
    const next = replaceSignalFeedQuery(
      'sort=top-power&top=now',
      'stage',
      'archived',
      DEFAULT_SIGNAL_FEED_STAGE,
    );
    expect(
      resolveSignalFeedTimeFrame(
        next.get(SIGNAL_TIME_FRAME_QUERY_KEY),
        next.get(LEGACY_TOP_WINDOW_QUERY_KEY),
        'month',
      ),
    ).toBe('week');
  });
});
