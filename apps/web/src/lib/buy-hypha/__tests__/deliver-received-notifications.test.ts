import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  findPersonById: vi.fn(),
  notifyInvestor: vi.fn(),
  notifyMembers: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@hypha-platform/core/server', () => ({
  claimInvestorPurchaseNotification: mocks.claim,
  findPersonById: mocks.findPersonById,
}));
vi.mock('@hypha-platform/notifications/server', () => ({
  notifyInvestorTransferReceived: mocks.notifyInvestor,
  notifyMembersInvestmentReceived: mocks.notifyMembers,
}));

import { deliverInvestorDepositNotifications } from '../deliver-received-notifications';
import type { IngestNotifyPayload } from '@hypha-platform/core/server';

const db = { name: 'notify-db' } as never;
const NOW = '2026-12-10T10:40:00.000Z';

function item(
  overrides: Partial<IngestNotifyPayload['purchase']> = {},
): IngestNotifyPayload {
  return {
    needsManualMatch: false,
    purchase: {
      id: 'purchase-sentinel',
      personId: 42,
      walletAddress: '0xA11CE00000000000000000000000000000000B0B',
      transferReference: 'HYPHA-5MLX7PM5',
      status: 'received',
      intendedAmount: '1.00',
      intendedCurrency: 'usd',
      intendedHyphaAmount: '4.00',
      receivedAmount: '1.08',
      receivedCurrency: 'usdc',
      submittedAt: NOW,
      receivedAt: NOW,
      notifiedAt: null,
      createdAt: NOW,
      ...overrides,
    },
  };
}

describe('deliverInvestorDepositNotifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.claim.mockResolvedValue(true);
    mocks.findPersonById.mockResolvedValue({
      id: 42,
      slug: 'ada',
      email: 'ada@example.test',
    });
    mocks.notifyInvestor.mockResolvedValue(undefined);
    mocks.notifyMembers.mockResolvedValue(undefined);
  });

  it('claims notified_at before sending, and skips when the claim loses', async () => {
    mocks.claim.mockResolvedValueOnce(false);
    const notified = await deliverInvestorDepositNotifications(
      [item()],
      ['ada'],
      { db },
    );
    expect(notified).toBe(0);
    expect(mocks.notifyInvestor).not.toHaveBeenCalled();
    expect(mocks.notifyMembers).not.toHaveBeenCalled();
  });

  it('does not send again when members notify throws after the claim', async () => {
    mocks.notifyMembers.mockRejectedValue(new Error('onesignal-sentinel'));
    const notified = await deliverInvestorDepositNotifications(
      [item()],
      ['ada'],
      { db },
    );
    expect(mocks.claim).toHaveBeenCalledWith(
      'purchase-sentinel',
      expect.anything(),
    );
    expect(mocks.notifyInvestor).toHaveBeenCalled();
    expect(notified).toBe(0);
  });
});
