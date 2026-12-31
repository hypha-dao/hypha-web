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

  it('keeps polling while a role is still active even after endsAt', () => {
    expect(
      coreContributorRefreshIntervalMs(
        [{ status: 'active', endsAt: '2026-06-15T11:59:59.000Z' }],
        NOW,
      ),
    ).toBe(POLL.BACKGROUND);
  });

  it('stops polling when every role has left active', () => {
    expect(
      coreContributorRefreshIntervalMs(
        [
          { status: 'expired', endsAt: '2026-06-15T11:59:59.000Z' },
          { status: 'rejected', endsAt: null },
        ],
        NOW,
      ),
    ).toBe(0);
  });
});
