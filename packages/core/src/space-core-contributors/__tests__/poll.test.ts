import { describe, expect, it } from 'vitest';
import { POLL } from '../../common/poll-intervals';
import { coreContributorRefreshIntervalMs } from '../poll';

const NOW = Date.parse('2026-06-15T12:00:00.000Z');

describe('coreContributorRefreshIntervalMs', () => {
  it('polls live while a role is still proposed', () => {
    expect(
      coreContributorRefreshIntervalMs(
        [{ status: 'proposed', endsAt: null }],
        NOW,
      ),
    ).toBe(POLL.LIVE);
  });

  it('polls in the background while an active term has not ended', () => {
    expect(
      coreContributorRefreshIntervalMs(
        [{ status: 'active', endsAt: '2026-06-15T12:00:00.001Z' }],
        NOW,
      ),
    ).toBe(POLL.BACKGROUND);
  });

  it('stops polling when every active term has ended', () => {
    expect(
      coreContributorRefreshIntervalMs(
        [{ status: 'active', endsAt: '2026-06-15T11:59:59.000Z' }],
        NOW,
      ),
    ).toBe(0);
  });

  it('does not treat a missing or unreadable end as a live term', () => {
    expect(
      coreContributorRefreshIntervalMs(
        [
          { status: 'active', endsAt: null },
          { status: 'expired', endsAt: 'not-a-date' },
        ],
        NOW,
      ),
    ).toBe(0);
  });
});
