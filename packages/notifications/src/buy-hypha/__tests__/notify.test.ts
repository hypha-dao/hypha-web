import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sendEmailNotifications: vi.fn(),
  sendEmailNotificationsToEmails: vi.fn(),
  sendPushNotifications: vi.fn(),
  getAppBaseUrl: vi.fn(() => 'https://app.hypha.earth'),
}));

vi.mock('server-only', () => ({}));
vi.mock('../../mutations', () => ({
  sendEmailNotifications: mocks.sendEmailNotifications,
  sendEmailNotificationsToEmails: mocks.sendEmailNotificationsToEmails,
  sendPushNotifications: mocks.sendPushNotifications,
}));
vi.mock('@hypha-platform/core/server', () => ({
  getAppBaseUrl: mocks.getAppBaseUrl,
}));
vi.mock('@hypha-platform/core/client', () => ({
  shortWalletAddress: (address: string | null | undefined) => {
    if (!address) return '';
    const trimmed = address.trim();
    if (trimmed.length < 10) return trimmed;
    return `${trimmed.slice(0, 6)}…${trimmed.slice(-4)}`;
  },
}));

import {
  notifyInvestorTransferReceived,
  notifyInvestorTransferSubmitted,
  notifyMembersInvestmentReceived,
} from '../notify';

describe('buy HYPHA notification fan-out', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sendEmailNotifications.mockResolvedValue(null);
    mocks.sendEmailNotificationsToEmails.mockResolvedValue(null);
    mocks.sendPushNotifications.mockResolvedValue(null);
  });

  it('emails and pushes the investor on submit, including a direct address', async () => {
    await notifyInvestorTransferSubmitted({
      slug: 'ada',
      email: 'ada@example.test',
      transferReference: 'HYPHA-K7M2Q9NX',
    });
    expect(mocks.sendEmailNotifications).toHaveBeenCalledWith(
      expect.objectContaining({
        usernames: ['ada'],
        subject: 'We recorded your HYPHA transfer',
      }),
    );
    expect(mocks.sendPushNotifications).toHaveBeenCalledWith(
      expect.objectContaining({ usernames: ['ada'] }),
    );
    expect(mocks.sendEmailNotificationsToEmails).toHaveBeenCalledWith(
      expect.objectContaining({ emails: ['ada@example.test'] }),
    );
  });

  it('thanks the investor when the deposit is received', async () => {
    await notifyInvestorTransferReceived({
      slug: 'ada',
      email: null,
      receivedAmount: '15000.00',
      receivedCurrency: 'eur',
    });
    expect(mocks.sendEmailNotifications).toHaveBeenCalledWith(
      expect.objectContaining({
        usernames: ['ada'],
        subject: 'Your HYPHA transfer was received',
      }),
    );
    expect(mocks.sendEmailNotificationsToEmails).not.toHaveBeenCalled();
  });

  it('fans out New investment received to every member slug', async () => {
    await notifyMembersInvestmentReceived({
      slugs: ['ada', 'bob'],
      receivedAmount: '15000.00',
      receivedCurrency: 'eur',
      intendedAmount: '15000.00',
      intendedCurrency: 'eur',
      intendedHyphaAmount: '43200.00',
      walletAddress: '0xA11CE00000000000000000000000000000000B0B',
      needsManualMatch: false,
    });
    expect(mocks.sendEmailNotifications).toHaveBeenCalledWith(
      expect.objectContaining({
        usernames: ['ada', 'bob'],
        subject: 'New investment received',
      }),
    );
    expect(mocks.sendPushNotifications).toHaveBeenCalledWith(
      expect.objectContaining({ usernames: ['ada', 'bob'] }),
    );
    const body = mocks.sendEmailNotifications.mock.calls[0]?.[0]
      ?.body as string;
    expect(body).toContain('15000.00 EUR');
    expect(body).toContain('43200.00 HYPHA');
    expect(body).toContain('Entered:');
    expect(body).toContain('0xA11C…0B0B');
    expect(body).not.toContain('ada@example.test');
  });

  it('marks unmatched member mail as needing a manual match', async () => {
    await notifyMembersInvestmentReceived({
      slugs: ['ada'],
      receivedAmount: '1000.00',
      receivedCurrency: 'usd',
      walletAddress: null,
      needsManualMatch: true,
    });
    const body = mocks.sendEmailNotifications.mock.calls[0]?.[0]
      ?.body as string;
    expect(body).toContain('needs a manual match');
  });
});
